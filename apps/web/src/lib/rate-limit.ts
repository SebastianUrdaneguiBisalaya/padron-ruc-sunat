interface Bucket {
  tokens: number;
  updated: number;
}

/**
 * Lets each member do `burst` requests at once and `perSecond` afterwards. It lives in memory, so
 * it starts again with the server.
 */
export function createRateLimit(burst: number, perSecond: number, now = () => performance.now()) {
  const buckets = new Map<string, Bucket>();

  /** Counts a request. Returns the seconds to wait, or 0 if it is allowed. */
  return (memberId: string): number => {
    const time = now();
    const bucket = buckets.get(memberId) ?? { tokens: burst, updated: time };
    const tokens = Math.min(burst, bucket.tokens + ((time - bucket.updated) / 1000) * perSecond);
    const allowed = tokens >= 1;
    buckets.set(memberId, { tokens: allowed ? tokens - 1 : tokens, updated: time });
    return allowed ? 0 : Math.ceil((1 - tokens) / perSecond);
  };
}
