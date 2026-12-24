/**
 * Fixed-window rate limiter, keyed by caller (usually client IP).
 *
 * Honest limitation: state lives in this process's memory, so it only
 * limits per instance. Behind multiple instances, move the counters to
 * Redis (or your platform's edge limiter). The interface stays the same.
 *
 * The clock is injectable so tests can travel in time instead of sleeping.
 */

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

interface Window {
  count: number;
  resetsAt: number;
}

export class RateLimiter {
  readonly #limit: number;
  readonly #windowMs: number;
  readonly #now: () => number;
  readonly #windows = new Map<string, Window>();

  constructor(opts: { limit: number; windowMs: number; now?: () => number }) {
    if (opts.limit < 1) throw new Error("rate limit must be at least 1");
    if (opts.windowMs < 1) throw new Error("rate limit window must be positive");
    this.#limit = opts.limit;
    this.#windowMs = opts.windowMs;
    this.#now = opts.now ?? Date.now;
  }

  check(key: string): RateLimitDecision {
    const now = this.#now();
    let window = this.#windows.get(key);
    if (window === undefined || now >= window.resetsAt) {
      window = { count: 0, resetsAt: now + this.#windowMs };
      this.#windows.set(key, window);
      this.#prune(now);
    }
    window.count += 1;
    const allowed = window.count <= this.#limit;
    return {
      allowed,
      limit: this.#limit,
      remaining: Math.max(0, this.#limit - window.count),
      retryAfterSeconds: allowed ? 0 : Math.ceil((window.resetsAt - now) / 1000),
    };
  }

  /** Drop expired windows so a long-lived process doesn't grow forever. */
  #prune(now: number): void {
    if (this.#windows.size < 1024) return;
    for (const [key, window] of this.#windows) {
      if (now >= window.resetsAt) this.#windows.delete(key);
    }
  }
}
