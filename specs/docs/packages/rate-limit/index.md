---
tags:
  - package
  - security
  - rate-limit
related:
  - specs/docs/packages/safe-http/index
---

# Rate limit

The `@zaytra/rate-limit` package (subpath `zaytra/rate-limit`) counts requests in fixed windows. The
limiter only counts: the calling code decides what a rejection means for the operation contract
(`userErrors`, HTTP 429, workflow rejection).

## Model

A limiter request `RateLimitRequest` describes one bucket: a key, `limit`, and `windowSeconds`.
`consume` counts one hit and returns a `RateLimitDecision`:

- `allowed` — the hit fits within the limit;
- `current` — the number of hits in the current window, including this one;
- `retryAfterSeconds` — how many seconds remain until the end of the window, at least 1.

The window is fixed and aligned to time: it ends at a moment that is a multiple of its length. The
counter is deleted at the end of its window.

The key is limited to 512 characters, the window to 31 days; the limit and window are positive
integers. An invalid request is rejected with `TypeError("RATE_LIMIT_REQUEST_INVALID")`.

## Implementations

| Class                            | Where it is used                                                        |
| -------------------------------- | ----------------------------------------------------------------------- |
| `UpstashFixedWindowRateLimiter`  | stage and production: shared counter in Upstash Redis REST, Redis clock |
| `InMemoryFixedWindowRateLimiter` | local development and e2e: single-process counters                      |
| `UnavailableRateLimiter`         | environment without a counter store: every request is rejected          |

The Upstash limiter counts a hit with a single Lua script (`INCR` and `PEXPIREAT` to the end of the
window), so the counter is atomic across all processes. `keyPrefix` isolates the bucket owner, for
example `apps:http` or `iam:application-auth`.

## Store failure

Limiters fail closed by default: if the store did not respond, responded with an error, or returned
an unexpected shape, `consume` throws `RateLimitUnavailableError` (code `RATE_LIMIT_UNAVAILABLE`)
and the request is not let through. The Upstash request timeout is 2 seconds (`timeoutMs`).

## Multiple buckets

`consumeRateLimits(limiter, requests)` goes through the buckets of one request in order (for
example, IP, email, and project) and stops at the first rejection, so that a rejected request does
not consume the remaining buckets. The result is `{ allowed: true }` or the key of the rejecting
bucket and `retryAfterSeconds`.

## Personal data in keys

IP addresses, emails, and phone numbers do not reach the counter store in plain form. The key
segment is built via `rateLimitDigest(secret, ...parts)` — HMAC-SHA256 in base64url. The secret is
set by the bucket owner; an empty secret is rejected.
