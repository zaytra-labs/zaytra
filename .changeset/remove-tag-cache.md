---
"zaytra": minor
"@zaytra/cli": minor
---

### Breaking changes

The platform reads IAM and App installation data directly and removes the tag-based cache, the
`zaytra/cache` entry point, cache decorators and broker cache envelopes. The CLI no longer creates
the cache schema.

### Upgrade notes

Remove the `cache` section from project configuration and replace cached loaders with request-scoped
DataLoaders. Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` for IAM rate limiting
outside sandbox environments. Upgrade the gateway and services together.
