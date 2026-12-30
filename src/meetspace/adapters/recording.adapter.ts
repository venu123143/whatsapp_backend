import type { Router } from "mediasoup/types";

export interface RecordingResult {
  storage_url: string;
  file_name: string;
}

/**
 * Decoupled recording port (Dependency Inversion).
 * Implementations (e.g. FFmpeg RoomMixerRecorder -> S3) can be plugged in without
 * coupling call or media handlers to recording internals.
 */
export interface IRecordingAdapter {
  onRoomStarted: (room_id: string, router: Router) => Promise<void>;
  onPeerMediaChanged: (room_id: string, peer_id: string) => Promise<void>;
  onPeerRemoved: (room_id: string, peer_id: string) => Promise<void>;
  onRoomEnded: (room_id: string) => Promise<RecordingResult | null>;
  isRoomRecording: (room_id: string) => boolean;
}

/**
 * Default no-op recording adapter (zero FFmpeg overhead, disabled by default).
 */
export class NoopRecordingAdapter implements IRecordingAdapter {
  public async onRoomStarted(_room_id: string, _router: Router): Promise<void> {
    return undefined;
  }

  public async onPeerMediaChanged(_room_id: string, _peer_id: string): Promise<void> {
    return undefined;
  }

  public async onPeerRemoved(_room_id: string, _peer_id: string): Promise<void> {
    return undefined;
  }

  public async onRoomEnded(_room_id: string): Promise<RecordingResult | null> {
    return null;
  }

  public isRoomRecording(_room_id: string): boolean {
    return false;
  }
}
