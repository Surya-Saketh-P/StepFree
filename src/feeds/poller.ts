import { fetchMtaFeeds, isFixtureModeEnabled, type FetchFeedsResult } from './mta';

export const POLL_INTERVAL_MS = 45_000;
export const BASE_BACKOFF_MS = 15_000;
export const MAX_BACKOFF_MS = 180_000;

export interface PollerCallbacks {
  onSuccess: (result: FetchFeedsResult) => void;
  onError: (error: Error, attempt: number) => void;
}

export function nextBackoffDelayMs(consecutiveFailures: number): number {
  if (consecutiveFailures <= 0) return POLL_INTERVAL_MS;
  const delay = BASE_BACKOFF_MS * Math.pow(2, consecutiveFailures - 1);
  return Math.min(delay, MAX_BACKOFF_MS);
}

export class FeedPoller {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;
  private consecutiveFailures = 0;
  private inFlight = false;
  private callbacks: PollerCallbacks;

  constructor(callbacks: PollerCallbacks) {
    this.callbacks = callbacks;
  }

  start(immediate: boolean = true): void {
    if (!this.stopped) return;
    this.stopped = false;
    if (immediate) {
      void this.pollNow();
    } else {
      this.scheduleNext(POLL_INTERVAL_MS);
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  async pollNow(): Promise<void> {
    if (this.inFlight) return;
    this.inFlight = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    let nextDelay = POLL_INTERVAL_MS;
    try {
      const result = await fetchMtaFeeds({ forceFixture: isFixtureModeEnabled() });
      this.consecutiveFailures = 0;
      this.callbacks.onSuccess(result);
    } catch (err) {
      this.consecutiveFailures += 1;
      nextDelay = nextBackoffDelayMs(this.consecutiveFailures);
      this.callbacks.onError(
        err instanceof Error ? err : new Error('Unknown feed error'),
        this.consecutiveFailures,
      );
    } finally {
      this.inFlight = false;
      if (!this.stopped) {
        this.scheduleNext(nextDelay);
      }
    }
  }

  private scheduleNext(delayMs: number): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.pollNow();
    }, delayMs);
  }
}
