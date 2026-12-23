---
name: zaytra-public-http
description:
  "Build the end-user surface of a Zaytra service on its public HTTP listener: public pages people
  open in a browser, JSON read models, forms and email links that write through durable workflows,
  rate limits. Use when a Zaytra product has users who are not customer staff (subscribers,
  visitors, bookers). Only for customer projects, not for the Zaytra framework repository."
---

# Public HTTP in a Zaytra service

Customer staff use the admin shell. Everyone else (visitors of a status page, subscribers, people
who book or vote) reaches the product through a Fastify plugin on the service's public listener.
Last verified on `zaytra@0.1.0-beta.4` (a status page: HTML page, JSON API, subscribe form, confirm
and unsubscribe links from email). Read `zaytra-service` first; this skill covers what it does not.
When a detail here disagrees with the installed version, follow
`zaytra-saas-app/references/versioning.md`.

## Scope: customer projects only

These skills are for projects built on Zaytra, never for the Zaytra framework itself. Before any
other step, check where you are:

- **Customer project** (go on): the root `package.json` lists `zaytra` in `dependencies` and the
  project has `zaytra.yml` and `specs/system/`.
- **Framework repository** (stop): the root `package.json` is `@zaytra/services` or has
  `workspaces`, or `packages/zaytra/package.json` exists. Do not apply this skill there; tell the
  user it only applies to customer projects and follow that repository's own `AGENTS.md`.

## 1. Declare the listener

```ts
// services/<name>/src/service.ts
http: {
  public: { port: { config: "public_http.port" }, roles: ["api"], surface: "public",
            plugins: [publicStatusPlugin] },
},
```

```yaml
# zaytra.yml
services:
  status-pages:
    public_http:
      port: 10110 # free port above the one add service gave
      public_base_url: http://localhost:10110 # used to build links in emails
      rate_limit_secret: local-development-rate-limit-secret
```

The plugin reads its settings with `runtime.config.public_http.<key>`. `/healthz` is added
automatically. Never mount Admin GraphQL here.

## 2. Address tenants by a public key, not ids

Give the public aggregate a unique `slug` column (`UNIQUE (slug)`, lowercase `[a-z0-9-]`, 3 to 64
chars) and resolve the tenant from it. Raw project or organization ids never appear in URLs or
responses. Have the `projectCreated` handler launch an idempotent workflow to create the slug. Let
admins change it in the admin UI.

## 3. Context: there is no admin user

Plugin handlers run outside any service context. To run a use case (and so a repository or a
workflow), open a context with the tenant scope yourself. There is no `public` context kind; use
`"action"`:

```ts
const inScope = <T>(
  scope: { organizationId?: string; projectId?: string },
  work: () => Promise<T>,
) => runtime.contexts.run(runtime.createContext("action", { scope }), work);

const page = await inScope({}, () => runtime.runUseCase(GetPublicPage, { slug }));
```

Read use cases that look the tenant up by slug run with an empty scope; writes get the scope of the
tenant the slug or token resolved to.

## 4. Writes: anonymous workflows

A public write (subscribe, confirm, unsubscribe) is still a durable workflow started from a use case
with `this.workflows`, exactly like an admin write, but the workflow has **no `@Policy`** (there is
no user to check). Write an ADR that says which workflows are public and what protects them (rate
limit, token, double opt-in).

```ts
// route
app.post("/status/:slug/subscribe", async (request, reply) => {
  if (await limited(request, reply, "subscribe", 10)) return;
  const params = slugParams.safeParse(request.params);
  // `runtime.repos` is untyped in a plugin: narrow it with `Repositories` from "#service".
  const repos = runtime.repos as Repositories;
  const page = params.success ? await repos.page.findBySlug(params.data.slug) : null;
  if (!page) return reply.code(404).send({ error: "NOT_FOUND" });
  const body = subscribeBody.safeParse(request.body);
  if (!body.success) return reply.code(400).send({ error: "INVALID_EMAIL" });
  await inScope({ organizationId: page.organizationId, projectId: page.projectId }, () =>
    runtime.runUseCase(StartSubscribe, { email: body.data.email, requestTimestamp: Date.now() }),
  );
  return reply.code(202).send({ status: "CHECK_YOUR_INBOX" });
});
// use case: scope comes from the context the route opened, never from the body
export class StartSubscribe extends UseCase<{ email: string; requestTimestamp: number }, void> {
  static readOnly = true;
  async execute(input: { email: string; requestTimestamp: number }): Promise<void> {
    const { organizationId, projectId } = this.ctx.scope;
    if (!organizationId || !projectId) throw new Error("A project is required");
    await this.workflows.subscribe(
      { organizationId, projectId, email: input.email },
      {
        idempotency: {
          source: "time-window",
          organizationId,
          resourceId: projectId,
          operation: "subscribe",
          content: { email: input.email },
          requestTimestamp: input.requestTimestamp,
          windowMs: 60_000,
        },
      },
    );
  }
}
```

- Keep an application-level unique key per project and normalized email. Deduplicate deliveries
  independently of workflow history and schedule confirmation mail after commit.
- Answer the same way whether or not the email already exists (no account enumeration).
- Links from email carry a random token (`randomBytes(24).toString("base64url")` inside a
  `@WorkflowStep`, unique column), never an id. The token use case looks the row up, then starts the
  workflow with the row's `organizationId`/`projectId` and `source: "content"` idempotency.
- Unknown or used tokens answer 404 with a neutral message.

## 5. Rate limits

```ts
import {
  consumeRateLimits,
  InMemoryFixedWindowRateLimiter,
  rateLimitDigest,
} from "zaytra/rate-limit";

const limiter = new InMemoryFixedWindowRateLimiter("status-pages-public");
const secret = String(runtime.config.public_http.rate_limit_secret);
const limited = async (
  request: FastifyRequest,
  reply: FastifyReply,
  bucket: string,
  limit: number,
) => {
  const decision = await consumeRateLimits(limiter, [
    { key: `${bucket}:${rateLimitDigest(secret, request.ip)}`, limit, windowSeconds: 60 },
  ]);
  if (decision.allowed) return false;
  await reply
    .code(429)
    .header("retry-after", String(decision.retryAfterSeconds))
    .send({ error: "RATE_LIMITED" });
  return true;
};
```

One bucket per route family; writes get much lower limits than reads. The in-memory limiter counts
per process: say so in the hand-over when more than one replica will run.

## 6. Pages for people: HTML from the plugin

When people open the surface in a browser, serve HTML from the same route and keep JSON for API
clients (content negotiation on `Accept`):

```ts
const wantsHtml = (request: FastifyRequest) =>
  String(request.headers.accept ?? "").includes("text/html");

app.get("/status/:slug", async (request, reply) => {
  // ...rate limit, validate, load `page`
  reply.header("cache-control", "public, max-age=30").header("vary", "accept");
  return wantsHtml(request)
    ? reply.type("text/html").send(renderPage(page, slug))
    : reply.send(page);
});
```

- Render with template literals in `src/http/html.ts`. Escape **every** interpolated value:

```ts
export const esc = (value: unknown) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
```

- Inline the CSS; no external scripts or fonts. Forms post JSON with a few lines of inline `fetch`
  and show a message by status code (202, 400, 429). Fastify parses only JSON bodies by default, so
  a plain `<form method="post">` without script needs `@fastify/formbody`; not covered here.
- Confirm and unsubscribe links render a small HTML message page for browsers.
- A separate front-end app is out of scope for one run; note it as a next step if the product needs
  a rich UI.

## 7. Spec and verify

- One feature spec for the public surface: which fields each route returns (and which it must not:
  ids, URLs of private resources, emails), status codes, rate limits, the HTML page.
- Verify with `curl` (JSON and `-H 'accept: text/html'`), a stored-XSS probe (`<b>xss</b>` in a
  title must come back escaped), a 429 after the limit, and a screenshot of the page in a headless
  browser. Details: `zaytra-smoke-testing`.

## Checklist

- [ ] Listener declared, port and settings in `zaytra.yml`.
- [ ] Tenant resolved from a slug or token; no raw ids in URLs or responses.
- [ ] Use cases run inside `runtime.contexts.run(runtime.createContext("action", { scope }), ...)`.
- [ ] Public writes are workflows without `@Policy`, recorded in an ADR, with idempotency.
- [ ] Every route rate limited; writes stricter than reads.
- [ ] HTML escaped everywhere; JSON for API clients; `vary: accept`.
