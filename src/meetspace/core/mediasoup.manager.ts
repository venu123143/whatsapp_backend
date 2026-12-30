import { createWorker } from "mediasoup";
import type { Router, Worker, WorkerLogTag } from "mediasoup/types";
import type { MeetspaceConfig } from "../config/meetspace.config.js";
import {
  MEETSPACE_LIMITS,
  MEETSPACE_LOG_TAGS,
  MEETSPACE_MEDIA_CODECS,
} from "../constants/meetspace.constants.js";
import type { MeetspaceLogger } from "../types/index.js";

/**
 * Manages the Mediasoup worker pool with round-robin router allocation,
 * automatic worker respawn on crash (no hard process exit), and graceful shutdown.
 */
export class MediasoupManager {
  private readonly workers: Worker[] = [];
  private next_worker_index = 0;
  private is_shutting_down = false;
  private is_initialized = false;

  constructor(private readonly config: MeetspaceConfig, private readonly logger: MeetspaceLogger) {}

  public async initialize(): Promise<void> {
    if (this.is_initialized || !this.config.enabled) {
      return;
    }

    this.is_shutting_down = false;
    const worker_promises: Array<Promise<Worker>> = [];

    for (let index = 0; index < this.config.worker_count; index += 1) {
      worker_promises.push(this.spawnWorker(index));
    }

    const spawned_workers = await Promise.all(worker_promises);
    this.workers.push(...spawned_workers);
    this.is_initialized = true;
    this.logger.info("meetspace", `Initialized ${this.workers.length} mediasoup worker(s)`);
  }

  public isReady(): boolean {
    return this.workers.some((worker) => !worker.closed);
  }

  public getNextWorker(): Worker {
    const alive_workers = this.workers.filter((worker) => !worker.closed);
    if (alive_workers.length === 0) {
      throw new Error("No active mediasoup workers available");
    }

    const selected_worker = alive_workers[this.next_worker_index % alive_workers.length];
    this.next_worker_index = (this.next_worker_index + 1) % alive_workers.length;
    return selected_worker;
  }

  public async createRouter(): Promise<Router> {
    const worker = this.getNextWorker();
    return worker.createRouter({ mediaCodecs: MEETSPACE_MEDIA_CODECS });
  }

  public async close(): Promise<void> {
    this.is_shutting_down = true;
    for (const worker of this.workers) {
      if (!worker.closed) {
        worker.close();
      }
    }
    this.workers.length = 0;
    this.is_initialized = false;
    this.logger.info("meetspace", "All mediasoup workers closed");
  }

  private async spawnWorker(slot_index: number): Promise<Worker> {
    const worker = await createWorker({
      logLevel: this.config.log_level,
      logTags: [...MEETSPACE_LOG_TAGS] as WorkerLogTag[],
      rtcMinPort: this.config.rtc_min_port,
      rtcMaxPort: this.config.rtc_max_port,
    });

    worker.on("died", () => {
      this.handleWorkerDied(slot_index, worker);
    });

    return worker;
  }

  private handleWorkerDied(slot_index: number, dead_worker: Worker): void {
    this.logger.error("meetspace", `Mediasoup worker died [pid=${dead_worker.pid}, slot=${slot_index}]`);

    const worker_position = this.workers.indexOf(dead_worker);
    if (worker_position !== -1) {
      this.workers.splice(worker_position, 1);
    }

    if (this.is_shutting_down) {
      return;
    }

    const restart_timer = setTimeout(() => {
      void this.respawnWorker(slot_index);
    }, MEETSPACE_LIMITS.WORKER_RESTART_DELAY_MS);
    restart_timer.unref();
  }

  private async respawnWorker(slot_index: number): Promise<void> {
    if (this.is_shutting_down) {
      return;
    }

    try {
      const replacement_worker = await this.spawnWorker(slot_index);
      this.workers.push(replacement_worker);
      this.logger.info("meetspace", `Respawned mediasoup worker [pid=${replacement_worker.pid}, slot=${slot_index}]`);
    } catch (error) {
      this.logger.error("meetspace", `Failed to respawn mediasoup worker [slot=${slot_index}]`, error);
    }
  }
}
