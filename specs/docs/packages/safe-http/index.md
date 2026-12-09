---
tags:
  - package
  - security
  - http
related:
  - specs/docs/packages/rate-limit/index
---

# Safe HTTP

The `@zaytra/safe-http` package (subpath `zaytra/safe-http`) sends outgoing HTTP requests to
user-provided URLs: webhook addresses, image sources, App `outboundHttp`. The package closes SSRF: a
request must not reach the platform's internal network, cloud metadata, or loopback, including via a
DNS answer changing between the check and the connection.

## Model

1. `parseSafeUrl(url, policy)` validates a URL without network access: scheme, port, absence of
   credentials, known internal names (`localhost`, `*.localhost`, `metadata`,
   `metadata.google.internal`), and IP literals. Used when a URL is saved.
2. `resolveSafeTarget(url, policy, resolver?)` repeats the syntactic checks, resolves the name once,
   and returns a `SafeTarget` with the address the connection is pinned to (`pinnedIp`,
   `pinnedFamily`). A name whose addresses are all forbidden is rejected. If the DNS answer mixes
   public and forbidden addresses, the first public one is chosen.
3. `safeRequest(target, options)` sends one request to the pinned address. The name is not resolved
   again: `lookup` always answers with the address from `SafeTarget`. SNI and certificate
   verification use the host name from the URL. Redirects are returned as a regular response and are
   not followed: the calling code checks each next address again via `resolveSafeTarget`. Cookies
   and shared agents are not used.

`pinnedLookup(target)` is for code that calls `node:http` itself, for example streaming image
downloads in media.

## Forbidden addresses

`isForbiddenAddress` forbids the IPv4 networks `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`,
`127.0.0.0/8`, `169.254.0.0/16` (including `169.254.169.254`), `172.16.0.0/12`, `192.0.0.0/24`,
`192.0.2.0/24`, `192.88.99.0/24`, `192.168.0.0/16`, `198.18.0.0/15`, `198.51.100.0/24`,
`203.0.113.0/24`, `224.0.0.0/4`, and `240.0.0.0/4`. For IPv6, the following are forbidden: `::`,
`::1`, `fc00::/7`, `fe80::/10`, `fec0::/10`, `ff00::/8`, documentation `2001:db8::/32` and
`3fff::/20`, benchmarking `2001:2::/48`, Teredo `2001::/32` (hides the destination IPv4), local
NAT64 `64:ff9b:1::/48`, and `100::/64`. The IPv4-mapped forms (`::ffff:a.b.c.d` and hexadecimal),
deprecated IPv4-compatible (`::a.b.c.d`), IPv4-translated (`::ffff:0:a.b.c.d`), NAT64
(`64:ff9b::/96`), and 6to4 (`2002::/16`) are unwrapped and checked as IPv4. An unrecognized address
is considered forbidden.

Names are compared without the trailing dot: `localhost.` and `metadata.google.internal.` are
rejected the same way as without it.

## Policy

| Field                  | Default      | Purpose                                                      |
| ---------------------- | ------------ | ------------------------------------------------------------ |
| `protocols`            | `["https:"]` | Allowed schemes                                              |
| `ports`                | scheme port  | Allowed explicit ports; `"any"` disables the check           |
| `allowedPrivateHosts`  | empty        | Names (lowercase) that are allowed to have private addresses |
| `allowPrivateNetworks` | `false`      | Allows everything local; development and e2e only            |

`allowPrivateNetworks` also enables `http:` and any port. It must not be enabled where the service
serves real clients.

## Errors

All rejections are a `SafeHttpError` with a code:

| Code                | When                                                                     |
| ------------------- | ------------------------------------------------------------------------ |
| `URL_INVALID`       | The URL cannot be parsed; the scheme, port, or credentials are forbidden |
| `FORBIDDEN_NETWORK` | The host or all of its addresses are in internal networks                |
| `DNS`               | The name did not resolve or has no addresses                             |
| `CONNECT`           | The connection was not established                                       |
| `TLS`               | Certificate or TLS handshake error                                       |
| `TIMEOUT`           | `connectTimeoutMs` (5 s) or `timeoutMs` (10 s) expired                   |

`classifyTransportError` maps a Node socket error to these codes; the calling code uses them to
decide whether to retry the request.

## Response

`safeRequest` keeps at most `maxResponseBytes` (4 KiB by default) of the response body in memory,
discards the rest, and sets `truncated`. The response contains `statusCode`, headers, the body, and
`durationMs`.

## Use in media

`services/media` validates image URLs via `resolveSafeTarget` with the policy
`protocols: ["http:", "https:"]`, `ports: "any"`, and `allowedPrivateHosts` from
`MEDIA_REMOTE_IMAGE_ALLOWED_PRIVATE_HOSTS` (`localhost` is added in the sandbox). The connection is
pinned via `pinnedLookup`; each redirect is checked again. Media reports `DNS` errors as an
unavailable source, and other rejections as `REMOTE_IMAGE_URL_NOT_ALLOWED` or
`REMOTE_IMAGE_URL_INVALID`.
