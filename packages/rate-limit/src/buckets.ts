import { createHmac } from "node:crypto";

import type { RateLimiter, RateLimitRequest } from "./limiter.js";

export type RateLimitBucketsDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      /** Key of the bucket that refused the request. */
      readonly key: string;
      readonly retryAfterSeconds: number;
    };

/**
 * Consumes several buckets of one request (per IP, per email, per project) in order and stops at
 * the first refusal, so a refused request does not spend the remaining buckets.
 */
export async function consumeRateLimits(
  limiter: RateLimiter,
  requests: readonly RateLimitRequest[],
): Promise<RateLimitBucketsDecision> {
  for (const request of requests) {
    const decision = await limiter.consume(request);
    if (!decision.allowed) {
      return Object.freeze({
        allowed: false,
        key: request.key,
        retryAfterSeconds: decision.retryAfterSeconds,
      });
    }
  }
  return Object.freeze({ allowed: true });
}

/**
 * Derives a bucket key segment from personal data (IP, email, phone) so the shared counter store
 * never holds the raw value.
 */
export function rateLimitDigest(secret: string, ...parts: readonly string[]): string {
  if (!secret) {
    throw new TypeError("RATE_LIMIT_DIGEST_SECRET_REQUIRED");
  }
  return createHmac("sha256", secret).update(parts.join("\u0000")).digest("base64url");
}
