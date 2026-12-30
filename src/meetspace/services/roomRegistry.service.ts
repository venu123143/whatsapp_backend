import type { Consumer, Producer, Router, WebRtcTransport } from "mediasoup/types";
import { DEFAULT_MEDIA_STATE, MEETSPACE_LIMITS } from "../constants/meetspace.constants.js";
import type {
  InCallChatMessage,
  MediaTrackType,
  MeetspaceCallType,
  MeetspaceUserIdentity,
  PeerMediaState,
  PeerRecord,
  PeerSnapshot,
  ProducerSummary,
  RoomRecord,
  RoomSnapshot,
  TransportDirection,
  TransportEntry,
} from "../types/index.js";

export interface CreateRoomInput {
  room_id: string;
  router: Router;
  call_type: MeetspaceCallType;
  host_user_id: string;
  password?: string;
}

export interface RemovePeerResult {
  removed_peer: PeerRecord;
  remaining_peer_count: number;
  room_closed: boolean;
}

export interface ProducerLookupResult {
  peer_id: string;
  peer: PeerRecord;
  producer: Producer;
}

const toProducerSummary = (producer: Producer): ProducerSummary => ({
  producer_id: producer.id,
  kind: producer.kind,
  media_type: (producer.appData?.media_type as MediaTrackType | undefined) ?? producer.kind,
  paused: producer.paused,
});

const toPeerSnapshot = (peer: PeerRecord): PeerSnapshot => ({
  peer_id: peer.peer_id,
  user_id: peer.user.user_id,
  name: peer.user.name,
  profile: peer.user.profile,
  media_state: { ...peer.media_state },
  producers: Array.from(peer.producers.values()).map((producer) => toProducerSummary(producer)),
});

/**
 * Encapsulated in-memory registry for active SFU rooms, peers, transports,
 * producers, consumers, media state, and ephemeral in-call chat.
 */
export class RoomRegistryService {
  private readonly rooms = new Map<string, RoomRecord>();

  public hasRoom(room_id: string): boolean {
    return this.rooms.has(room_id);
  }

  public getRoom(room_id: string): RoomRecord | undefined {
    return this.rooms.get(room_id);
  }

  public getRouter(room_id: string): Router | undefined {
    return this.rooms.get(room_id)?.router;
  }

  public createRoom(input: CreateRoomInput): RoomRecord {
    const existing_room = this.rooms.get(input.room_id);
    if (existing_room) {
      return existing_room;
    }

    const room_record: RoomRecord = {
      room_id: input.room_id,
      router: input.router,
      call_type: input.call_type,
      host_user_id: input.host_user_id,
      password: input.password,
      peers: new Map(),
      chat_messages: [],
      is_locked: false,
      is_recording: false,
      created_at: new Date(),
    };

    this.rooms.set(input.room_id, room_record);
    return room_record;
  }

  public closeRoom(room_id: string): void {
    const room = this.rooms.get(room_id);
    if (!room) return;

    for (const peer of room.peers.values()) {
      this.cleanupPeerResources(peer);
    }
    room.peers.clear();

    if (!room.router.closed) {
      room.router.close();
    }
    this.rooms.delete(room_id);
  }

  public validateRoomPassword(room_id: string, password?: string): boolean {
    const room = this.rooms.get(room_id);
    if (!room || !room.password) return true;
    return room.password === password;
  }

  public setRoomLocked(room_id: string, is_locked: boolean): boolean {
    const room = this.rooms.get(room_id);
    if (!room) return false;
    room.is_locked = is_locked;
    return true;
  }

  public setActiveCallId(room_id: string, call_id: string | undefined): void {
    const room = this.rooms.get(room_id);
    if (!room) return;
    room.active_call_id = call_id;
  }

  public addPeer(room_id: string, peer_id: string, user: MeetspaceUserIdentity): PeerRecord | null {
    const room = this.rooms.get(room_id);
    if (!room || room.peers.has(peer_id)) {
      return null;
    }

    const peer_record: PeerRecord = {
      peer_id,
      user,
      transports: new Map(),
      producers: new Map(),
      consumers: new Map(),
      media_state: { ...DEFAULT_MEDIA_STATE },
      joined_at: new Date(),
    };

    room.peers.set(peer_id, peer_record);
    return peer_record;
  }

  public getPeer(room_id: string, peer_id: string): PeerRecord | undefined {
    return this.rooms.get(room_id)?.peers.get(peer_id);
  }

  public getPeerRoomIds(peer_id: string): string[] {
    const matched_room_ids: string[] = [];
    for (const [room_id, room] of this.rooms.entries()) {
      if (room.peers.has(peer_id)) {
        matched_room_ids.push(room_id);
      }
    }
    return matched_room_ids;
  }

  public removePeer(room_id: string, peer_id: string): RemovePeerResult | null {
    const room = this.rooms.get(room_id);
    const peer = room?.peers.get(peer_id);
    if (!room || !peer) {
      return null;
    }

    this.cleanupPeerResources(peer);
    room.peers.delete(peer_id);

    const remaining_peer_count = room.peers.size;
    let room_closed = false;

    if (remaining_peer_count === 0) {
      if (!room.router.closed) {
        room.router.close();
      }
      this.rooms.delete(room_id);
      room_closed = true;
    }

    return { removed_peer: peer, remaining_peer_count, room_closed };
  }

  public addTransport(room_id: string, peer_id: string, transport: WebRtcTransport, direction: TransportDirection): boolean {
    const peer = this.getPeer(room_id, peer_id);
    if (!peer) return false;
    peer.transports.set(transport.id, { transport, direction });
    return true;
  }

  public findTransport(room_id: string, peer_id: string, transport_id: string): TransportEntry | undefined {
    return this.getPeer(room_id, peer_id)?.transports.get(transport_id);
  }

  public findTransportByDirection(room_id: string, peer_id: string, direction: TransportDirection): TransportEntry | undefined {
    const peer = this.getPeer(room_id, peer_id);
    if (!peer) return undefined;
    for (const entry of peer.transports.values()) {
      if (entry.direction === direction) {
        return entry;
      }
    }
    return undefined;
  }

  public addProducer(room_id: string, peer_id: string, producer: Producer): boolean {
    const peer = this.getPeer(room_id, peer_id);
    if (!peer) return false;
    peer.producers.set(producer.id, producer);
    return true;
  }

  public getProducer(room_id: string, peer_id: string, producer_id: string): Producer | undefined {
    return this.getPeer(room_id, peer_id)?.producers.get(producer_id);
  }

  public findProducerOwner(room_id: string, producer_id: string): ProducerLookupResult | null {
    const room = this.rooms.get(room_id);
    if (!room) return null;

    for (const [peer_id, peer] of room.peers.entries()) {
      const producer = peer.producers.get(producer_id);
      if (producer) {
        return { peer_id, peer, producer };
      }
    }
    return null;
  }

  public removeProducer(room_id: string, peer_id: string, producer_id: string): Producer | null {
    const peer = this.getPeer(room_id, peer_id);
    const producer = peer?.producers.get(producer_id);
    if (!peer || !producer) return null;

    if (!producer.closed) {
      producer.close();
    }
    peer.producers.delete(producer_id);
    return producer;
  }

  public addConsumer(room_id: string, peer_id: string, consumer: Consumer): boolean {
    const peer = this.getPeer(room_id, peer_id);
    if (!peer) return false;
    peer.consumers.set(consumer.id, consumer);
    return true;
  }

  public removeConsumer(room_id: string, peer_id: string, consumer_id: string): boolean {
    const peer = this.getPeer(room_id, peer_id);
    const consumer = peer?.consumers.get(consumer_id);
    if (!peer || !consumer) return false;

    if (!consumer.closed) {
      consumer.close();
    }
    peer.consumers.delete(consumer_id);
    return true;
  }

  public updatePeerMediaState(room_id: string, peer_id: string, patch: Partial<PeerMediaState>): PeerMediaState | null {
    const peer = this.getPeer(room_id, peer_id);
    if (!peer) return null;
    peer.media_state = { ...peer.media_state, ...patch };
    return { ...peer.media_state };
  }

  public isAnyoneScreenSharing(room_id: string, exclude_peer_id?: string): boolean {
    const room = this.rooms.get(room_id);
    if (!room) return false;

    for (const [peer_id, peer] of room.peers.entries()) {
      if (exclude_peer_id && peer_id === exclude_peer_id) continue;
      if (peer.media_state.is_screen_sharing) {
        return true;
      }
    }
    return false;
  }

  public buildRoomSnapshot(room_id: string): RoomSnapshot | null {
    const room = this.rooms.get(room_id);
    if (!room) return null;

    return {
      room_id: room.room_id,
      call_type: room.call_type,
      is_locked: room.is_locked,
      is_recording: room.is_recording,
      peers: Array.from(room.peers.values()).map((peer) => toPeerSnapshot(peer)),
    };
  }

  public addChatMessage(room_id: string, chat_message: InCallChatMessage): boolean {
    const room = this.rooms.get(room_id);
    if (!room) return false;

    room.chat_messages.push(chat_message);
    if (room.chat_messages.length > MEETSPACE_LIMITS.MAX_CHAT_HISTORY) {
      room.chat_messages.shift();
    }
    return true;
  }

  public getChatMessages(room_id: string): InCallChatMessage[] {
    return this.rooms.get(room_id)?.chat_messages ?? [];
  }

  public toggleMessageLike(room_id: string, message_id: string, user_id: string): InCallChatMessage | null {
    const room = this.rooms.get(room_id);
    const message = room?.chat_messages.find((item) => item.message_id === message_id);
    if (!message) return null;

    const existing_index = message.liked_by.indexOf(user_id);
    if (existing_index === -1) {
      message.liked_by.push(user_id);
    } else {
      message.liked_by.splice(existing_index, 1);
    }
    return message;
  }

  public closeAllRooms(): void {
    const room_ids = Array.from(this.rooms.keys());
    for (const room_id of room_ids) {
      this.closeRoom(room_id);
    }
  }

  private cleanupPeerResources(peer: PeerRecord): void {
    for (const consumer of peer.consumers.values()) {
      if (!consumer.closed) {
        consumer.close();
      }
    }
    peer.consumers.clear();

    for (const producer of peer.producers.values()) {
      if (!producer.closed) {
        producer.close();
      }
    }
    peer.producers.clear();

    for (const transport_entry of peer.transports.values()) {
      if (!transport_entry.transport.closed) {
        transport_entry.transport.close();
      }
    }
    peer.transports.clear();
  }
}
