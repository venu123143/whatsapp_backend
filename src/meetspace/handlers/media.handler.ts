import {
  createWebRtcTransport,
  serializeTransportParams,
} from "../core/transport.factory.js";
import type {
  ConnectTransportPayload,
  ConsumeBatchPayload,
  ConsumerPayload,
  MediaTrackType,
  MeetspaceAckCallback,
  ProducePayload,
  TransportDirection,
  TransportParamsPayload,
} from "../types/index.js";
import {
  formatErrorMessage,
  type MeetspaceHandlerContext,
} from "../socket/socketHelpers.js";
import { BaseMeetspaceHandler } from "./base.handler.js";

interface CreateTransportPayload {
  room_id?: string;
  direction?: TransportDirection;
}

interface ResumeConsumersPayload {
  room_id?: string;
  consumer_ids?: string[];
}

interface ProducerTargetPayload {
  room_id?: string;
  producer_id?: string;
}

export class MediaHandler extends BaseMeetspaceHandler {
  constructor(context: MeetspaceHandlerContext) {
    super(context);
  }

  public register(): void {
    this.on("media:create_transport", (raw_payload, raw_cb) => this.handleCreateTransport(raw_payload, raw_cb));
    this.on("media:connect_transport", (raw_payload, raw_cb) => this.handleConnectTransport(raw_payload, raw_cb));
    this.on("media:produce", (raw_payload, raw_cb) => this.handleProduce(raw_payload, raw_cb));
    this.on("media:consume_batch", (raw_payload, raw_cb) => this.handleConsumeBatch(raw_payload, raw_cb));
    this.on("media:resume_consumers", (raw_payload, raw_cb) => this.handleResumeConsumers(raw_payload, raw_cb));
    this.on("media:pause_producer", (raw_payload, raw_cb) => this.handlePauseProducer(raw_payload, raw_cb));
    this.on("media:resume_producer", (raw_payload, raw_cb) => this.handleResumeProducer(raw_payload, raw_cb));
    this.on("media:close_producer", (raw_payload, raw_cb) => this.handleCloseProducer(raw_payload, raw_cb));
  }

  public closePeerProducerAndNotify(room_id: string, producer_id: string): boolean {
    const { socket, user, room_registry } = this.context;
    const peer = room_registry.getPeer(room_id, socket.id);
    if (!peer) return false;

    const removed_producer = room_registry.removeProducer(room_id, socket.id, producer_id);
    if (!removed_producer) return false;

    const media_type = (removed_producer.appData?.media_type as MediaTrackType | undefined) ?? removed_producer.kind;
    socket.to(room_id).emit("media:producers_closed", {
      room_id,
      peer_id: socket.id,
      producer_ids: [producer_id],
    });

    if (media_type === "screen") {
      room_registry.updatePeerMediaState(room_id, socket.id, { is_screen_sharing: false });
      socket.to(room_id).emit("screen:state_changed", {
        room_id,
        peer_id: socket.id,
        user_id: user.user_id,
        name: user.name,
        is_screen_sharing: false,
      });
    }

    this.syncRecordingSafe(room_id, socket.id);
    return true;
  }

  private syncRecordingSafe(room_id: string, peer_id: string): void {
    const peer = this.context.room_registry.getPeer(room_id, peer_id);
    const task = !peer || peer.producers.size === 0
      ? this.context.recording_adapter.onPeerRemoved(room_id, peer_id)
      : this.context.recording_adapter.onPeerMediaChanged(room_id, peer_id);

    task.catch((error: unknown) => {
      this.context.logger.error("meetspace", `Recording sync failed room=${room_id} peer=${peer_id}`, error);
    });
  }

  private async handleCreateTransport(raw_payload: unknown, raw_cb: unknown): Promise<void> {
    const payload = raw_payload as CreateTransportPayload;
    const callback = raw_cb as MeetspaceAckCallback<TransportParamsPayload> | undefined;
    const { socket, config, room_registry } = this.context;

    const room_id = payload?.room_id?.trim();
    const direction = payload?.direction;
    if (!room_id || (direction !== "send" && direction !== "recv")) {
      this.ackError(callback, "room_id and valid direction (send|recv) are required", "VALIDATION_ERROR");
      return;
    }

    const router = room_registry.getRouter(room_id);
    if (!router) {
      this.ackError(callback, "Room not found", "ROOM_NOT_FOUND");
      return;
    }

    try {
      const transport = await createWebRtcTransport(router, config);
      const added = room_registry.addTransport(room_id, socket.id, transport, direction);
      if (!added) {
        transport.close();
        this.ackError(callback, "Peer not found in room", "PEER_NOT_FOUND");
        return;
      }

      this.ackSuccess(callback, serializeTransportParams(transport));
    } catch (error) {
      this.ackError(callback, formatErrorMessage(error, "Failed to create transport"), "TRANSPORT_ERROR");
    }
  }

  private async handleConnectTransport(raw_payload: unknown, raw_cb: unknown): Promise<void> {
    const payload = raw_payload as ConnectTransportPayload;
    const callback = raw_cb as MeetspaceAckCallback<{ connected: boolean }> | undefined;
    const { socket, room_registry } = this.context;

    const transport_entry = room_registry.findTransport(payload?.room_id, socket.id, payload?.transport_id);
    if (!transport_entry) {
      this.ackError(callback, "Transport not found", "TRANSPORT_NOT_FOUND");
      return;
    }

    await transport_entry.transport.connect({ dtlsParameters: payload.dtls_parameters });
    this.ackSuccess(callback, { connected: true });
  }

  private async handleProduce(raw_payload: unknown, raw_cb: unknown): Promise<void> {
    const payload = raw_payload as ProducePayload;
    const callback = raw_cb as MeetspaceAckCallback<{ producer_id: string }> | undefined;
    const { socket, user, room_registry } = this.context;

    const room_id = payload?.room_id?.trim();
    const transport_entry = room_registry.findTransport(room_id, socket.id, payload?.transport_id);
    if (!room_id || !transport_entry) {
      this.ackError(callback, "Send transport not found", "TRANSPORT_NOT_FOUND");
      return;
    }

    const media_type: MediaTrackType = payload.media_type ?? payload.kind;
    const producer = await transport_entry.transport.produce({
      kind: payload.kind,
      rtpParameters: payload.rtp_parameters,
      appData: { media_type, user_id: user.user_id },
    });

    room_registry.addProducer(room_id, socket.id, producer);
    if (media_type === "screen") {
      room_registry.updatePeerMediaState(room_id, socket.id, { is_screen_sharing: true });
    }

    producer.on("transportclose", () => {
      this.closePeerProducerAndNotify(room_id, producer.id);
    });

    this.syncRecordingSafe(room_id, socket.id);
    const peer = room_registry.getPeer(room_id, socket.id);

    this.ackSuccess(callback, { producer_id: producer.id });

    if (peer) {
      socket.to(room_id).emit("media:producers_added", {
        room_id,
        peer_id: socket.id,
        user_id: user.user_id,
        name: user.name,
        media_state: { ...peer.media_state },
        producers: [
          {
            producer_id: producer.id,
            kind: producer.kind,
            media_type,
            paused: producer.paused,
          },
        ],
      });
    }
  }

  private async handleConsumeBatch(raw_payload: unknown, raw_cb: unknown): Promise<void> {
    const payload = raw_payload as ConsumeBatchPayload;
    const callback = raw_cb as MeetspaceAckCallback<{ consumers: ConsumerPayload[] }> | undefined;
    const { socket, room_registry } = this.context;

    const room_id = payload?.room_id?.trim();
    const router = room_id ? room_registry.getRouter(room_id) : undefined;
    const recv_entry = room_id ? room_registry.findTransportByDirection(room_id, socket.id, "recv") : undefined;

    if (!room_id || !router || !recv_entry) {
      this.ackError(callback, "Room or receive transport not found", "TRANSPORT_NOT_FOUND");
      return;
    }

    const producer_ids = Array.isArray(payload.producer_ids) ? payload.producer_ids : [];
    const consumers: ConsumerPayload[] = [];

    for (const producer_id of producer_ids) {
      const owner = room_registry.findProducerOwner(room_id, producer_id);
      if (!owner || !router.canConsume({ producerId: producer_id, rtpCapabilities: payload.rtp_capabilities })) {
        continue;
      }

      const consumer = await recv_entry.transport.consume({
        producerId: producer_id,
        rtpCapabilities: payload.rtp_capabilities,
        paused: owner.producer.kind === "video",
      });

      room_registry.addConsumer(room_id, socket.id, consumer);

      consumer.on("transportclose", () => {
        room_registry.removeConsumer(room_id, socket.id, consumer.id);
      });

      consumer.on("producerclose", () => {
        room_registry.removeConsumer(room_id, socket.id, consumer.id);
        socket.emit("media:consumer_closed", { room_id, consumer_id: consumer.id });
      });

      consumers.push({
        consumer_id: consumer.id,
        producer_id: owner.producer.id,
        peer_id: owner.peer_id,
        user_id: owner.peer.user.user_id,
        name: owner.peer.user.name,
        kind: consumer.kind,
        media_type: (owner.producer.appData?.media_type as MediaTrackType | undefined) ?? consumer.kind,
        rtp_parameters: consumer.rtpParameters,
        producer_paused: consumer.producerPaused,
      });
    }

    this.ackSuccess(callback, { consumers });
  }

  private async handleResumeConsumers(raw_payload: unknown, raw_cb: unknown): Promise<void> {
    const payload = raw_payload as ResumeConsumersPayload;
    const callback = raw_cb as MeetspaceAckCallback<{ resumed_count: number }> | undefined;
    const { socket, room_registry } = this.context;

    const peer = payload?.room_id ? room_registry.getPeer(payload.room_id, socket.id) : undefined;
    if (!peer) {
      this.ackError(callback, "Peer not found in room", "PEER_NOT_FOUND");
      return;
    }

    const consumer_ids = Array.isArray(payload.consumer_ids) ? payload.consumer_ids : [];
    const target_consumers = consumer_ids
      .map((id) => peer.consumers.get(id))
      .filter((consumer): consumer is NonNullable<typeof consumer> => Boolean(consumer && !consumer.closed));

    await Promise.all(target_consumers.map((consumer) => consumer.resume()));
    this.ackSuccess(callback, { resumed_count: target_consumers.length });
  }

  private async handlePauseProducer(raw_payload: unknown, raw_cb: unknown): Promise<void> {
    const payload = raw_payload as ProducerTargetPayload;
    const callback = raw_cb as MeetspaceAckCallback<{ paused: boolean }> | undefined;
    const { socket, room_registry } = this.context;

    if (!payload?.room_id || !payload?.producer_id) {
      this.ackError(callback, "room_id and producer_id are required", "VALIDATION_ERROR");
      return;
    }

    const producer = room_registry.getProducer(payload.room_id, socket.id, payload.producer_id);
    if (!producer) {
      this.ackError(callback, "Producer not found", "PRODUCER_NOT_FOUND");
      return;
    }

    await producer.pause();
    const media_type = (producer.appData?.media_type as MediaTrackType | undefined) ?? producer.kind;
    socket.to(payload.room_id).emit("media:producer_paused", {
      room_id: payload.room_id,
      peer_id: socket.id,
      producer_id: producer.id,
      media_type,
      paused: true,
    });
    this.ackSuccess(callback, { paused: true });
  }

  private async handleResumeProducer(raw_payload: unknown, raw_cb: unknown): Promise<void> {
    const payload = raw_payload as ProducerTargetPayload;
    const callback = raw_cb as MeetspaceAckCallback<{ paused: boolean }> | undefined;
    const { socket, room_registry } = this.context;

    if (!payload?.room_id || !payload?.producer_id) {
      this.ackError(callback, "room_id and producer_id are required", "VALIDATION_ERROR");
      return;
    }

    const producer = room_registry.getProducer(payload.room_id, socket.id, payload.producer_id);
    if (!producer) {
      this.ackError(callback, "Producer not found", "PRODUCER_NOT_FOUND");
      return;
    }

    await producer.resume();
    const media_type = (producer.appData?.media_type as MediaTrackType | undefined) ?? producer.kind;
    socket.to(payload.room_id).emit("media:producer_paused", {
      room_id: payload.room_id,
      peer_id: socket.id,
      producer_id: producer.id,
      media_type,
      paused: false,
    });
    this.ackSuccess(callback, { paused: false });
  }

  private handleCloseProducer(raw_payload: unknown, raw_cb: unknown): void {
    const payload = raw_payload as ProducerTargetPayload;
    const callback = raw_cb as MeetspaceAckCallback<{ closed: boolean }> | undefined;

    if (!payload?.room_id || !payload?.producer_id) {
      this.ackError(callback, "room_id and producer_id are required", "VALIDATION_ERROR");
      return;
    }

    const closed = this.closePeerProducerAndNotify(payload.room_id, payload.producer_id);
    if (!closed) {
      this.ackError(callback, "Producer not found", "PRODUCER_NOT_FOUND");
      return;
    }
    this.ackSuccess(callback, { closed: true });
  }
}
