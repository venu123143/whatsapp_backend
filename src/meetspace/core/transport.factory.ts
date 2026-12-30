import type { Router, TransportListenInfo, WebRtcTransport } from "mediasoup/types";
import type { MeetspaceConfig } from "../config/meetspace.config.js";
import { MEETSPACE_LIMITS } from "../constants/meetspace.constants.js";
import type { TransportParamsPayload } from "../types/index.js";

const buildListenInfos = (announced_ip: string): TransportListenInfo[] => [
  {
    protocol: "udp",
    ip: "0.0.0.0",
    announcedAddress: announced_ip,
  },
  {
    protocol: "tcp",
    ip: "0.0.0.0",
    announcedAddress: announced_ip,
  },
];

export const createWebRtcTransport = async (router: Router, config: MeetspaceConfig): Promise<WebRtcTransport> => {
  const transport = await router.createWebRtcTransport({
    listenInfos: buildListenInfos(config.announced_ip),
    initialAvailableOutgoingBitrate: MEETSPACE_LIMITS.INITIAL_OUTGOING_BITRATE,
    enableUdp: true,
    enableTcp: true,
    preferUdp: true,
    enableSctp: true,
    iceConsentTimeout: MEETSPACE_LIMITS.ICE_CONSENT_TIMEOUT_SECONDS,
  });

  await Promise.all([
    transport.setMaxIncomingBitrate(MEETSPACE_LIMITS.MAX_INCOMING_BITRATE),
    transport.setMaxOutgoingBitrate(MEETSPACE_LIMITS.MAX_OUTGOING_BITRATE),
  ]);

  transport.on("dtlsstatechange", (dtls_state) => {
    if (dtls_state === "closed" || dtls_state === "failed") {
      transport.close();
    }
  });

  return transport;
};

export const serializeTransportParams = (transport: WebRtcTransport): TransportParamsPayload => ({
  id: transport.id,
  ice_parameters: transport.iceParameters,
  ice_candidates: transport.iceCandidates,
  dtls_parameters: transport.dtlsParameters,
  sctp_parameters: transport.sctpParameters,
});
