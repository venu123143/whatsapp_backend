import { MEETSPACE_LIMITS } from "../constants/meetspace.constants.js";

interface RateBucket {
  tokens: number;
  last_refill_ms: number;
}

/**
 * Per-socket token bucket rate limiter with explicit cleanup on disconnect
 * to prevent memory leaks.
 */
export class ChatRateLimiterService {
  private readonly buckets = new Map<string, RateBucket>();

  constructor(private readonly capacity: number = MEETSPACE_LIMITS.CHAT_RATE_CAPACITY, private readonly refill_per_second: number = MEETSPACE_LIMITS.CHAT_RATE_REFILL_PER_SECOND) {}

  public consume(socket_id: string): boolean {
    const now_ms = Date.now();
    const bucket = this.buckets.get(socket_id) ?? {
      tokens: this.capacity,
      last_refill_ms: now_ms,
    };

    const elapsed_seconds = Math.max(0, (now_ms - bucket.last_refill_ms) / 1000);
    bucket.tokens = Math.min(this.capacity, bucket.tokens + elapsed_seconds * this.refill_per_second);
    bucket.last_refill_ms = now_ms;

    if (bucket.tokens < 1) {
      this.buckets.set(socket_id, bucket);
      return false;
    }

    bucket.tokens -= 1;
    this.buckets.set(socket_id, bucket);
    return true;
  }

  public remove(socket_id: string): void {
    this.buckets.delete(socket_id);
  }

  public clear(): void {
    this.buckets.clear();
  }
}
