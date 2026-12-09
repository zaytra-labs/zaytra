# Plan: multilevel caching with tag-based invalidation (reference implementation: user and project)

> Historical plan: tag delivery to Redis via a child workflow, the reconciler, `shadow` mode,
> `l2_validation`, and the `@TransactionalStep` requirement for tag writes have been replaced by tag
> versions in Postgres ([[specs/docs/adrs/cache-tag-versions]], ADR-022). The rules in effect are in
> `specs/docs/patterns/caching.md`.

Date: 2026-09-29. Revision 7. Revision 2 addressed: single-flight, `validUntil`, durable
invalidation outside a workflow, dependency completeness on bypass, SC-w6n3, L0 reset, the guarantee
boundary, saga, the cost of a cold read. Revision 3 addressed: invalidation delivery without a
terminal error (child workflow loop, no compensation), a ban on reusing incomplete results across
requests, dropping the negative cache for 401, conflicting versions of a single tag in composition,
E2E acceptance in `on` mode. Revision 4 addressed: a unique `deliveryId` per execution of a
transactional step, moving project access provision/remove into IAM workflows and an inventory of
IAM writes, a reconciler for the "commit → delivery start" window based on
`dbos.transaction_completion`, a mandatory expiry check for incomplete L0 results, the
`CacheSession` generation, the explicit operational cost (Redis is required for mutations to
complete), and an early prototype of durable delivery (stage 0b). Revision 5 addressed: idempotency
keys for bulk session revocation, a reconciler window based on `completed_at` instead of a watermark
in `setEvent`, no compensations on DBOS cancellation, better-auth exceptions from the architecture
check, the source of the old `name` when invalidating a project, gateway request arguments, session
revocation tags, the location of `transaction_completion`, the default cache mode, placement of 6.4
across stages. Revision 6: removed the guarantee that reads are up to date after a successful
mutation; the description of algorithms and acceptance now relies on checking observed tag versions
without promising immediate visibility of changes. Revision 7: the `@Cacheable` decorator with the
call mode `cache: "default" | "no-store"` for repository read methods; live reads inside a
transaction of that repository's manager and inside a `Cache.noStore()` scope; propagating the
live-read requirement through the broker to another runtime (4.4.1). Status: implementation in
progress; assessment against the criteria of section 14 is separate.

The reference implementation is the vertical scenario gateway-admin → IAM → project: admin context,
session, user, membership/permissions, project. Generic resolver decorators and removal of the old
caches in all services happen only after the vertical scenario works (section 14). After acceptance,
the pattern is recorded in `specs/docs/patterns/caching.md`.

Backward compatibility and backfill are not done (AGENTS.md).

## 1. Goal

1. Remove from the hot path of every Admin request the gateway → IAM HTTP call and ~11 SQL queries
   (~9 sequential round trips) used to build the admin context.
2. Give services a single caching mechanism with data in Upstash Redis (L2), an in-process L1 and a
   request-scoped L0, plus tag-based invalidation that the platform performs as a durable step after
   commit (consistency limitations: section 3).
3. Cache, as the reference: project (by name / by id), user (by id), session validation,
   organization membership and permissions, and the final `ResolvedAdminAccessContext` in the
   gateway.

Out of scope: caching data of other services, application-auth (application user sessions); the
bounded-staleness mode (`staleMs`) is not implemented in this iteration.

## 2. Initial state (verified against the code)

| Area                   | Fact                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Admin context          | On every HTTP request the gateway calls `POST /internal/admin-context/resolve` without a cache (`infra/federation/plugins/admin-context/index.ts:49-64,109-129`, `AdminContextClient.ts:40`). The signed JWS lives for 60 s but is rebuilt on every request (`AdminContextSigner.ts:27-51`).                                                                                                                                           |
| IAM resolver           | `AdminContextResolver.resolve` (`services/iam/src/api/http/admin-context/AdminContextResolver.ts:41-121`) sequentially runs: `validateAccessJwt` → broker `project.getCurrentProject` → `findMember` → 2×(`findUserRole` → `findRoleById`) → Casbin.                                                                                                                                                                                   |
| Session                | `UserRepository.validateAccessJwt` (`repositories/user/UserRepository.ts:60-83`): JWKS is cached for 1 h, then a SQL `session ⋈ user` query (`repositories/auth-session/AuthSessionRepository.ts:127-140`) on every call. The access JWT lives for 15 min (`auth/auth.ts:499`); the payload contains `sub` and `sid`.                                                                                                                  |
| Session revocation     | Admin `signOut` calls `AuthSessionRepository.revokeSession`/`revokeAllSessions` (`resolvers/admin/AuthMutationResolver.ts:93-97`); also `revokeSession` (`:144`) and `revokeOtherSessions` (`:231`) from `UserMutationResolver.ts:383,433`. All are `@Transactional` outside a DBOS workflow.                                                                                                                                          |
| better-auth (platform) | `createAuth` (`auth/auth.ts:82-96`): `bearer` + `jwt`, no `databaseHooks`. The platform-auth HTTP handler is not mounted (`auth.handler` is called only for application-auth). `BetterAuthUserRepository.signOut` (`:207`) is not called anywhere. In total: platform sessions are deleted only via `AuthSessionRepository`.                                                                                                           |
| User                   | `UserResolver.$preload` reads `user.findById` one at a time (`resolvers/admin/UserResolver.ts:18-24`); `findByIds` exists (`UserRepository.ts:138`). Profile: the `userUpdateProfile` workflow with `@TransactionalStep` (`workflows/user-update-profile/UserUpdateProfileWorkflow.ts:42,81`).                                                                                                                                         |
| Membership/permissions | Access mutations are the workflows in `workflows/OrganizationAccessWorkflows.ts` (`CreateRoles`, `AssignRole`, `MemberInvite`, `MemberRemove`, `MemberRoleChange`, `MemberAccessRemove`, `OwnershipTransfer`), `role-create/update/delete`, `organization-update/delete`, the `ProjectAccessProvision/Remove` scripts; the `aggregate_mutations` queue (runtime `aggregate-workers`).                                                  |
| Casbin                 | The enforcer is cached in a process `Map` without a TTL (`casbin/CasbinService.ts:267-279`); `invalidateEnforcer` clears only its own process (`:361`) → the monolith serves **stale permissions until restart** after roles change in `aggregate-workers` (bug).                                                                                                                                                                      |
| Project                | `GetCurrentProjectScript` → `ProjectRepository.findByName` (`repositories/project/ProjectRepository.ts:269`) + `loadIntegrations` (`:139-160`). `GetProjectByIdScript` → `findById` (`:234`). `loaders/ProjectLoader.ts` exists.                                                                                                                                                                                                       |
| Read transaction       | `Kernel.runScript` wraps every script in `txManager.run` (`services/project/src/kernel/Kernel.ts:107`).                                                                                                                                                                                                                                                                                                                                |
| Project writes         | `projectCreate` (`@TransactionalStep` in `ProjectCreateWorkflow.ts:189,194`), `projectUpdate` (`ProjectUpdateWorkflow.ts:233` `applyOperation`; name change via `ProjectUpdateSlugReadScript`), `projectDelete` (`ProjectDeleteWorkflow.ts:83`).                                                                                                                                                                                       |
| Existing caches        | `@Cache` (`packages/graphql-resolver/src/decorators/Cache.ts`) is not used, `getCache()` is a `{}` stub in 10 resolver bases; `cache-manager` lives in the memory of each `Kernel`; `iam/src/cache/AuthorizationCache.ts` is dead code.                                                                                                                                                                                                |
| Upstash                | Only `services/apps/src/http-ingress/UpstashRateLimitStore.ts` (REST `fetch`). The `UPSTASH_REDIS_REST_URL/TOKEN` secrets are issued only to runtime-* (`deploy/environments/stage/application.yml:302-315`), not to gateway-admin. The `@upstash/redis` package is not yet added.                                                                                                                                                     |
| Workflow runtime       | `createTransactionalStep` (`packages/workflow-runtime/src/transaction/decorators.ts:29`) → `runTransactionalStep`; the result is checkpointed. After the step, `getSagaContext().recordStep(method, name, args, ...)` stores the step's **arguments** (`saga/SagaExecutionContext.ts:23-31`). Workflows with `execution: "direct"` start in-process via `DBOS.startWorkflow` without a queue (`registry/WorkflowRegistry.ts:327,476`). |
| Libraries              | `lru-cache` 10.4.3 (transitive), `superjson` ^2.2.2.                                                                                                                                                                                                                                                                                                                                                                                   |

## 3. Cache checks and consistency limitations

### 3.1. Specification requirements

| Source                                                                                | Requirement                                                                                                                        | Mechanism in the plan                                          |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `specs/canonical/services/iam/workflow-member-invite.md:101`                          | assignment "applied immediately to access checks"                                                                                  | invalidation of membership, role and policy tags               |
| `workflow-member-remove.md` BR-mr04, `workflow-member-access-remove.md`               | access revocation                                                                                                                  | invalidation of access tags                                    |
| `query-user-query-my-sessions.md:28`                                                  | a revoked/expired session is not valid                                                                                             | session tag invalidation + expiry (`validUntil`)               |
| `specs/canonical/services/project/contract-project-query-context.md` BR-a3x9, SC-w6n3 | a stale profile field is allowed **only inside the signed context**; current fields are read by stable ID from the canonical state | read by ID with tag checks; load the canonical state on a miss |

The listed mechanisms do not by themselves prove that the immediate-freshness requirements are met.
This plan does not change the canonical specs; whether the cached paths comply with these
requirements remains a separate question until the cache is enabled.

### 3.2. Observed versions and visibility of changes

A request creates a `CacheSession` (L0) at the service or gateway entry point. Before returning a
complete entry, the cache compares its dependencies with the tag versions this request has read from
L2 and checks `validUntil`. A version mismatch or expiry results in a miss. Incomplete results are
handled according to the rules in 4.4 and 5.2.

A mutation waits for the `#cache` delivery to complete before returning its result. Confirmation
that versions were written to L2 does not mean other clients already observe those versions: a read
may get the state of a lagging replica. Therefore the plan does not promise that a new request is up
to date immediately after a successful mutation and does not set a maximum delay for visibility of
changes.

After its own write, a request resets L0 and DataLoader (6.6). This removes locally stored results,
but likewise does not promise immediate visibility of new versions in L2. TTL and `validUntil` limit
reuse of a particular entry; invalidation delivery and tag checks make it possible to reject the
entry once changed dependencies are detected.

## 4. Architecture

### 4.1. Levels

| Level | Where                                     | Lifetime                   | Stores                                                                         | Check before return                      |
| ----- | ----------------------------------------- | -------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------- |
| L0    | the request's `CacheSession` + DataLoader | request                    | snapshot of tag versions (only those read from L2 by this request), entry memo | `deps` against snapshot, `validUntil`    |
| L1    | in-process LRU (`lru-cache`)              | ≤ `validUntil`, byte limit | entry (value, `deps`, `validUntil`, `complete`)                                | `deps` against L0 snapshot, `validUntil` |
| L2    | Upstash Redis (REST)                      | ≤ `validUntil` (PX)        | entry + tag versions                                                           | source of observed versions              |
| L3    | Postgres (Neon)                           | —                          | data                                                                           | —                                        |

### 4.2. Entries and tags in Redis

```
Entry:  c:{ns}:{service}:{query}:v{N}:{argsHash}   HASH { v: <codec>, d: <json [[tag,ver],...]>, u: <validUntil ms> }   PEXPIREAT u
Tag:    t:{tag}                                     STRING <random version, 16 bytes base64url>, no TTL
```

- `ns` = `cache.namespace` (`ZAYTRA_COMMIT`): entries from different code versions do not mix; tags
  are shared.
- An entry is valid ⇔ `now < u − skew` and for every `[tag, ver]` in `d` the version observed by the
  request equals `ver`. `skew` = 1000 ms (node clocks are synchronized via NTP; checked in stage 0).
- Invalidation = `SET t:{tag} <rand>`; idempotent. A missing tag is initialized with `SET NX`;
  eviction of a tag yields a miss, not a false match (versions are random, not counters).
- Entries are stored in L2 only when `complete = true` (section 4.4).

### 4.3. Dependencies and expiry (`deps`, `validUntil`)

Each entry carries:

- `d`: dependencies: the query's declared tags (versions taken **before** loading), dynamic
  `cache.depend(tag)` (version taken at the time of the call; the call must precede reading the
  protected data), and the dependencies of all nested cached reads;
- `u` (`validUntil`): the absolute time until which the value is correct regardless of tags:
  `min(now + ttl, cache.expireAt(t) from the loader, u of all nested reads)`;
- `complete`: the completeness flag: `false` if at least one nested read went through bypass,
  failed, came from a call without a cache envelope, or exceeded limits.

`u` is absolute: moving an entry L2 → L1 → L0 and between services does not extend its expiry. The
TTL in L2 and L1 is set to `min(ttl, u − now)`.

Composition: the parent's `DependencyScope` merges `d` (union), `u` (minimum) and `complete`
(conjunction) of every nested read, whether local or received via broker/HTTP (section 6.5).

Version conflict: if the same tag arrives in `d` with different versions (different nested reads or
different services saw it before and after invalidation), the merge **does not pick** either of
them: `DependencyScope` records a `conflict`. A result with a conflict is treated as incomplete
(`complete = false`), is not stored and not shared (5.2); the value is returned to the current
request immediately without caching. The fill is not retried: the request's version snapshot is
fixed until `afterWrite()` (5.1, 6.6), and a retry would get the same conflict.

### 4.4. Bypass and completeness

The cache is not used (the read goes to the source):

- inside an active `InvalidationScope` (a write transaction) and inside a DBOS workflow
  (`DBOS.workflowID !== undefined`);
- `cache.mode = off`, the L2 breaker is open, the value exceeds the limit.

On bypass of a nested read during a parent's fill: `DependencyScope.markIncomplete(reason)`. A
parent with `complete = false` returns the value to the current request but is **not written** to
L1/L2 and passes `complete = false` to its own parent. This way a fresh project without project tags
never ends up in a cached IAM/gateway context.

#### 4.4.1. Call mode and mandatory live reads

Repository read methods are cached with the `@Cacheable(query, key)` decorator
(`packages/cache/src/ cacheable.ts`). The method's last parameter is
`CacheableOptions { cache?: "default" | "no-store" }`; its position immediately after the key
arguments is checked when the class is loaded (`CACHEABLE_SIGNATURE`). The mode names come from the
Fetch API.

| Call mode              | Behavior                                                                                                                                            |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `default` (not passed) | cache according to algorithm 5.1, unless there is a reason for a live read                                                                          |
| `no-store`             | L0/L1/L2 are neither read nor written; inside a parent's fill, versions of the declared tags are taken before loading and the parent stays complete |

A read is live regardless of the call mode (`Cache.liveReason()`), and the condition propagates to
nested calls:

| Reason         | Source of the signal              |
| -------------- | --------------------------------- |
| `no-store`     | a `Cache.noStore(fn)` scope (ALS) |
| `invalidation` | an active `InvalidationScope`     |
| `workflow`     | `DBOS.workflowID !== undefined`   |

ALS does not cross HTTP. Therefore, for any of these reasons `ServiceBroker` adds
`cache: "no-store"` to the broker call context, and `BrokerHttpServer` runs the action inside
`Cache.noStore`. The behavior does not depend on whether the services are in the same runtime.

A transaction is not on this list: it makes live only reads through its own manager. `@Cacheable`
checks the repository's `this.txManager.isInTransaction()` (the existing `TransactionManager` ALS).
Such a read can see uncommitted writes and holds the transaction's locks, so the cache is neither
read nor written, and the parent is marked incomplete. A transaction of another manager or service
does not have these properties and does not affect the read; it is not propagated through the
broker.

Consequence for the project Kernel: a script without `static readonly readOnly = true` runs in a
transaction and does not use the cache. Read scripts that need the cache are marked `readOnly`. The
IAM Kernel does not wrap scripts in a transaction.

Uncovered direct SQL reads inside the loader of a cached query are allowed only if they are
protected by that query's declared tags (a contract of the query definition; violations are caught
by shadow mode, section 12.2).

### 4.5. Read cost (round trips to Upstash)

| Case                                    | RTT                                                                                   | Commands                                                                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| L0 memo valid                           | 0                                                                                     | —                                                                                                                                 |
| L1 hit, all tags already in L0 snapshot | 0                                                                                     | —                                                                                                                                 |
| L1 hit, some tags outside the snapshot  | 1                                                                                     | `MGET` of the missing versions (auto-pipelining combines all reads of a tick)                                                     |
| L1 miss, L2 hit — option A              | 2                                                                                     | 1) `HGETALL` of the entry + `MGET` of the declared tags; 2) `MGET` of dynamic `deps` not among the declared tags and the snapshot |
| L1 miss, L2 hit — option B (Lua)        | 1                                                                                     | `EVALSHA`: the script reads the entry, decodes `d` (`cjson`), compares versions, returns value + versions or miss                 |
| miss                                    | +1 (`SET NX` for missing tags, if any) + load + 1 write (does not block the response) |                                                                                                                                   |

The choice between A and B is based on the stage 0 measurement (REST latency, cost of `EVALSHA` in
Upstash). Option A is the baseline; B is an optimization behind the flag
`cache.l2_validation: client | lua`.

## 5. Read algorithm

### 5.1. `cache.get(def, args, load)`

```
0. if bypass → DependencyScope.markIncomplete("bypass"); return load()
1. key = entryKey(def, scope, vary, args); session = CacheSession.current()
2. m = session.memo[key]
   if m and m.generation == session.generation and fresh(m) and (m.incomplete or validDeps(m))
      → merge(m); return m.v
3. l1 = L1.get(key);      if l1 and valid(l1) → memoPut(key, l1); merge(l1); return l1.v
4. declared = def.tags(scope, args)
   e = L2.read(key, declared)           // 4.5: fills session.snapshot with versions from L2
   if e and valid(e) → L1.set; memoPut(key, e); merge(e); return e.v
5. return fill(def, key, declared)      // 5.2
fresh(x)     = now < x.u − skew                      // expiry is ALWAYS checked
validDeps(x) = ∀[tag,ver]∈x.d: session.version(tag) == ver
valid(x)     = fresh(x) ∧ validDeps(x)
session.version(tag) = snapshot[tag] ?? (read from L2, SET NX if missing; store in snapshot)
```

`session.version` never takes versions from L1/the process, only from L2 as read by this request.
The checks are separate: `fresh` applies to any value, including an incomplete one (an incomplete
result has a known `u`: the minimum over the nested reads that managed to complete and the loader's
`expireAt`); `validDeps` applies only to complete ones. `memoPut` and the `session.generation`
generation: section 6.6.

### 5.2. Fill and single-flight

```
fill(def, key, declared):
  vers = declared.map(session.version)                     // snapshot before loading
  flightKey = key + hash(zip(declared, vers))
  f = flights.get(flightKey) ?? start(flightKey, () =>
        DependencyScope.run(initial = {d: zip(declared, vers), u: now+ttl, complete: true},
                            () => load()))
  r = await f                                              // {v, d, u, complete, conflict}
  if not r.complete or r.conflict:                         // an incomplete result is not shared
     if flight owner:
        markIncomplete(r.reason); memo(key, r, incomplete); return r.v
     else → return ownFill(def, key, declared)             // the joiner's own load
  if not valid(r) (against THIS waiter's snapshot):        // the waiter checks for itself
     markIncomplete("unstable"); return a fresh load() without caching
  if flight owner: L2.write(key, r) (asynchronously), L1.set(key, r)
  memo; merge(r); return r.v

ownFill = the same fill without registering in flights and without joining other flights
```

- Only waiters with identical versions of the declared tags are coalesced. A request that observes
  new versions after a mutation gets a different `flightKey` and performs its own load.
- Each waiter checks the result's dynamic `deps` against its own snapshot (the `valid(r)` line).
- A result with `complete = false` or `conflict` is given **only** to the flight owner. Every
  request that joined performs its own load (`ownFill`): incomplete dependencies cannot be checked,
  so a joining request does not reuse an uncheckable result of someone else's flight.
- L0 rules for incomplete results: the request's memo stores them with the `incomplete` flag and
  returns them only within the same request and the same session generation (the value was read
  after this request started and after its last write); `validDeps` is not applied to them, but
  `fresh` is **always** applied: an expired session or context is not returned even inside a long
  request. `afterWrite()` increments the generation and removes them together with the rest of the
  memo. They never go into L1/L2 or into flights.
- On invalidation during a fill, the entry keeps the versions taken before loading: a read that
  observes the changed version rejects such an entry.

### 5.3. `cache.getMany(def, argsList, loadMany)`

The same algorithm for a batch: a shared L2 read pipeline, one `loadMany` for the misses, per-item
checks by waiters. The basis of `createCachedLoader`.

## 6. Writes and invalidation

### 6.1. Declaration

```ts
// The tag function receives the method's arguments and its result (after the body runs, inside the
// same transaction). Anything needed for tags that is not in the arguments, the method returns itself.
@Invalidates(({ args: [id], result }: InvalidationInput<[string, UpdateProjectData], ProjectUpdateResult>) => [
  projectTags.project(id),
  ...(result ? [projectTags.projectName(result.previousName)] : []),
  ...(result && result.project.name !== result.previousName
    ? [projectTags.projectName(result.project.name), projectTags.organizationProjects(result.project.organizationId)]
    : []),
])
async update(id: string, data: UpdateProjectData): Promise<ProjectUpdateResult | null> { ... }
// ProjectUpdateResult = { project: Project; previousName: string }: the old name is taken in a single
// query UPDATE … FROM (SELECT name FROM project WHERE id = $1 FOR UPDATE) old RETURNING …, old.name.

this.cache.touch(projectTags.project(id));   // imperatively, when tags are computed along the way
```

Repositories of project-owned data (integrations, locales, address, brand, settings) that are called
from `applyOperation` do not know the `name`. They invalidate tags through the shared helper
`touchProject(tx, projectId)`: it reads `SELECT name FROM project WHERE id = $1 FOR SHARE` in the
current transaction and calls `touch(project:{id}, projectName:{name})`. `FOR SHARE` blocks a
concurrent name change until commit, so the name read matches the name at commit time.

### 6.2. The only allowed path: a DBOS workflow

`touch`/`@Invalidates` are allowed only inside a `@TransactionalStep` of a DBOS workflow. A call in
`TransactionManager.run` outside a workflow or outside a transaction → an error
(`CACHE_INVALIDATION_OUTSIDE_WORKFLOW`) in all environments. Reason: after commit the process may
crash before writing to Redis; only a DBOS checkpoint guarantees that the invalidation is completed
on recovery. A custom outbox table is not allowed
(`specs/docs/architecture/transactional-outbox.md`).

### 6.3. `@TransactionalStep` + the `#cache` step

Change to `packages/workflow-runtime/src/transaction/decorators.ts`:

1. The step body runs in `InvalidationScope.open()`.
2. The envelope `{ [CACHE_ENVELOPE]: 1, value, tags, deliveryId }` is checkpointed.
   `deliveryId = ${workflowId}:${invocationSeq}#cache`, where `invocationSeq` is the sequence number
   of the transactional step execution within the workflow (a counter in `SagaExecutionContext`,
   incremented on every call of any `@TransactionalStep`). On replay the workflow body runs in the
   same order, so the number is reproduced; in addition, `deliveryId` is computed inside the
   transaction and stored in the checkpoint, so replay takes it from the checkpoint rather than
   recomputing it. Two calls of the same method (for example, `applyOperation` for each
   `projectUpdate` operation, `ProjectUpdateWorkflow.ts:217-231`) get different IDs.
3. Right after commit and **before** the `#cache` step: `getSagaContext().recordStep(...)` for a
   step with a compensation (the order changes relative to the current code: the registration can no
   longer be lost if `#cache` fails).
4. If `tags.length > 0`: the `#cache` delivery (6.3.1); the parent waits for its result.
5. Returns `value`.

A compensating `@TransactionalStep` is a write like any other: it collects tags and runs its own
`#cache`.

#### 6.3.1. `#cache` delivery: a child workflow without a terminal error

Constraints of the installed DBOS that the solution is based on:

- automatic recovery picks up only workflows in `PENDING` (`getPendingWorkflows`,
  `@dbos-inc/dbos-sdk/dist/src/system_database.js:1105`); `ERROR` is not recovered;
- the error of a step that has exhausted its attempts is stored in the checkpoint and rethrown on
  replay;
- the current `@Workflow` starts compensation on any error in the body
  (`packages/workflow-runtime/src/workflow/decorators.ts:135-173`).

Therefore delivery cannot be a step with a finite number of attempts. Mechanism:

1. The parent starts the child workflow `cache.deliverInvalidation` via `DBOS.startWorkflow`
   (`execution: "direct"`, in-process, without a queue) with the ID **`deliveryId` from the envelope
   checkpoint** (6.3, item 2) and **`timeoutMS: null`**: the parent's deadline is not inherited
   (`@dbos-inc/dbos-sdk/dist/src/dbos.js:1196-1197`). DBOS checkpoints the child workflow start in
   the parent: on replay there is no second start, and the parent gets the same handle. Starting
   with an already existing ID (the reconciler got there first, 6.3.2) returns the existing
   workflow.
2. The child workflow body is a durable loop that **never throws**:
   ```
   attempt = 0
   loop:
     ok = await DBOS.runStep(tryInvalidate(tags))   // the step catches all errors and returns a boolean
     if ok → return
     attempt++; emit cache_invalidation_retry_total; if attempt ≥ 30 → alert (without stopping)
     await DBOS.sleep(min(200 ms · 2^attempt, 30 s))
   ```
   The workflow stays in `PENDING` for the whole time Redis is unavailable. After a process crash it
   is picked up by the regular recovery (`PENDING`); after Redis recovers, delivery completes on its
   own. Replay does not throw: failed attempts are checkpointed as `false`, not as an exception.
3. The parent waits on `handle.getResult()`. Until delivery is complete, the mutation result is
   unavailable to the initiator; the visibility limitations of written versions are described in
   3.2.
4. If the parent is cancelled or times out while waiting, DBOS moves it to `CANCELLED`. The body
   gets `DBOSWorkflowCancelledError` at the nearest step or wait boundary
   (`dbos-executor.js:390,450`); the DBOS timeout is implemented via the same cancellation. The
   child workflow continues delivery independently (`timeoutMS: null`, cancellation without
   `cancelChildren`). The mutation does not return a successful result; the data is committed. If
   the child workflow is cancelled after all, the reconciler resumes it (6.3.2).

Change to `@Workflow` (`workflow/decorators.ts:135-173`). The following are rethrown without
compensations, like `DBOSWorkflowConflictError` and admission errors today:

- `DBOSWorkflowCancelledError` and `DBOSAwaitedWorkflowCancelledError`. A cancelled workflow cannot
  run steps: compensating `@TransactionalStep`s would get the same error. Therefore the current
  practice of running compensations after cancellation does not roll back data anyway and only
  produces `WorkflowCompensationError`. After a transactional step commits, cancellation means "the
  data is committed, the reconciler completes delivery".
- errors with the `NON_COMPENSABLE` marker, including `CACHE_INVALIDATION_PENDING` from the
  alternative policy in 13.1 (bounded parent wait).

Other errors are handled as before.

Verified in the prototype (stage 0b) on the installed DBOS version:

- `timeoutMS: null` detaches the child's deadline (`dbos.js:1196`);
- cancelling the parent without `cancelChildren` does not cancel the child workflow
  (`cancelWorkflows(ids, cancelChildren = false)`, `system_database.js:1283`);
- a parent timeout results in `DBOSWorkflowCancelledError` in the body and does not start
  compensations;
- replay of the child loop with N failed steps continues from step N+1;
- starting with an existing ID returns the existing workflow.

#### 6.3.2. The window between commit and delivery start: the reconciler

The parent can be cancelled or interrupted by a timeout (DBOS checks for cancellation at the next
step boundary) after the transactional step commits but before `cache.deliverInvalidation` starts.
Recovery picks up only `PENDING`, not `CANCELLED`/`ERROR`; `timeoutMS: null` does not help a child
that does not exist yet.

Basis: drizzle-datasource writes the step result to `dbos.transaction_completion` (`workflow_id`,
`function_num`, `output`, `created_at`) **in the same transaction** as the data
(`@dbos-inc/drizzle-datasource/dist/index.js:77-82`; DDL:
`@dbos-inc/dbos-sdk/dist/src/datasource.js:187-197`). The envelope with `tags` and `deliveryId` is
the `output`. So the fact "data is committed, invalidation is needed" is stored atomically with the
commit in a DBOS table, not in a custom outbox table.

Location: `transaction_completion` is a datasource table. It lives in the application database
(`DATABASE_URL`, the schema from the datasource configuration, `dbos` by default), not in the DBOS
system database (`DBOS_DATABASE_URL`; in stage these are different secrets,
`deploy/environments/stage/application.yml:199-206`). The reconciler reads it through the
application datasource, and workflow statuses through the DBOS API.

`cache.reconcileInvalidations` is a scheduled workflow (role `scheduler`, monolith), every 15 s. It
has no watermark of its own: `DBOS.setEvent` is tied to a workflow ID, and each scheduled run has a
new ID. The window is defined by the run time; reprocessing is idempotent (step 3).

1. Candidates:
   `DBOS.listWorkflows({ status: [CANCELLED, ERROR, MAX_RECOVERY_ATTEMPTS_EXCEEDED], completedAfter })`.
   The filter uses `completed_at`, which DBOS sets on transition to any of these statuses
   (`system_database.js:885,1081,1304`: MAX_RECOVERY_ATTEMPTS_EXCEEDED, ERROR, CANCELLED). Therefore
   a parent created long ago (for example, one that hung in `PENDING` throughout a Redis outage) and
   cancelled recently falls into the window.
   - fast pass (every run): `completedAfter = scheduledTime − 60 s` (an overlap of four intervals);
   - catch-up pass (every 10 min): `completedAfter = now − 7 days`, covers scheduler downtime. If
     the scheduler has not run for more than 7 days, the `cache_reconciler_last_run_age_seconds`
     alert fires.
2. For each candidate:
   `SELECT function_num, output FROM <schema>.transaction_completion WHERE workflow_id = $1 AND error IS NULL`
   (a PK prefix, no index needed), deserialization with the DBOS serializer, selection of envelopes
   with `tags`.
3. For each envelope, the status of `deliveryId`:
   - workflow missing → `DBOS.startWorkflow` with this ID (idempotent);
   - `CANCELLED` or `MAX_RECOVERY_ATTEMPTS_EXCEEDED` → `DBOS.resumeWorkflow(deliveryId)`;
   - `SUCCESS` or `PENDING` → skip.
4. Additionally, all `cache.deliverInvalidation` in `CANCELLED` or `MAX_RECOVERY_ATTEMPTS_EXCEEDED`
   (cancelled with `cancelChildren`; a loop that crashes the process again and again) →
   `resumeWorkflow`, with an alert for the second status.

For successfully completed mutations, delivery runs before the result (6.3.1). For mutations
cancelled/failed after commit, the reconciler picks up delivery. Recovery time depends on its runs,
search windows and availability of dependencies. Completion of delivery does not set a deadline for
other clients to see the new versions (3.2).

The dependency on the internal format of `transaction_completion` and the DBOS serializer is pinned
by package versions and a format integration test (R24); when DBOS is upgraded, the test must pass.

Recovery scenarios (mandatory tests, section 12.3):

- process crash after a transactional step commits, before `#cache` starts → replay of the parent
  starts delivery (the transaction is not repeated);
- cancellation/timeout of the parent right after commit, before the child starts → the reconciler
  starts delivery with the `deliveryId` from `transaction_completion`;
- crash during the delivery loop → recovery of the child workflow (`PENDING`) continues the loop;
- delivery cancelled or delivery in `MAX_RECOVERY_ATTEMPTS_EXCEEDED` → the reconciler resumes it;
- a parent created before the fast-pass window and cancelled after a Redis outage → falls into the
  window by `completed_at`;
- Redis unavailable for longer than any reasonable limit → parent and delivery in `PENDING`, no
  compensation; after recovery delivery completes and the parent returns its result.

### 6.4. Session revocation via a direct workflow

`revokeSession`, `revokeAllSessions` and `revokeOtherSessions` move from a `@Transactional`
repository into the `iam.sessionRevoke` workflow with `execution: "direct"`:

- started in-process via `DBOS.startWorkflow` without a queue (`WorkflowRegistry.ts:327,476`), so
  there is no `aggregate_mutations` polling delay; `getResult` of a local workflow does not poll the
  database;
- `@TransactionalStep deleteSessions` → returns the deleted `sid`s (a list for `revokeAll/Other`)
  and the tags `iam:session:{sid}` for each deleted `sid`. `iam:user:{uid}` does not change:
  `iam.session.validate` depends on `session:{sid}`, and session revocation does not change user
  data;
- the `#cache` step (6.3); the resolver returns a response after the workflow result;
- the idempotency key (workflow ID) depends on the operation:

  | Operation                                  | Key                                                                                                                          | Rationale                                                                                                                                                    |
  | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | `signOut`                                  | `sessionRevoke:self:{sid}`                                                                                                   | there is a single target session and it is not recreated                                                                                                     |
  | `revokeSession(targetSid)`                 | `sessionRevoke:one:{targetSid}`                                                                                              | same                                                                                                                                                         |
  | `revokeAllSessions`, `revokeOtherSessions` | `sessionRevoke:{op}:{uid}:{idempotencyKey}`: the Admin mutation key (`admin-aggregate-mutations.md`), `requestId` without it | the set of sessions changes between calls; a key based on `sid` would return the first call's checkpoint, and sessions created after it would not be revoked |

- a repeated `signOut`/`revokeSession` for an already deleted session returns the checkpoint of the
  first run, where `#cache` has already run or will be run by recovery. Repeating a bulk revocation
  with the same mutation key (a client retry) returns the same result; a new call means a new key
  and a new set of `sid`s.

better-auth (platform):

- the unused `BetterAuthUserRepository.signOut` is removed;
- architecture test: calls to
  `auth.api.signOut|revokeSession|revokeSessions|revokeOtherSessions| updateUser|deleteUser|changePassword|changeEmail`
  for platform-auth are not allowed outside the corresponding workflows; mounting the platform-auth
  `auth.handler` is not allowed;
- `databaseHooks` are not used for durable invalidation delivery and are not added.

better-auth writes outside a workflow that remain allowed (closed list, 12.4):

| Write                                                                 | Why invalidation is not needed                                                                                                          |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| inserting `session` on sign-in (bearer/jwt)                           | a new `sid` could not have been cached: a missing session is not cached (9.2)                                                           |
| extending `session.expiresAt`/`updatedAt` (`updateAge`)               | the cache holds the old `expiresAt` as `validUntil`: the entry expires earlier, and a reload reads the new expiry                       |
| inserting `user`/`account`/`verification` on sign-up and verification | a new `uid` could not have been cached: a missing user is not cached (9.2); `account` and `verification` are not read by cached queries |

Any other change to `session`/`user` of the platform better-auth (deleting sessions, changing user
fields, deleting a user) happens only from a `@TransactionalStep` with `@Invalidates`.

### 6.5. Cache envelope via broker/HTTP

`ServiceBroker.call` (local and via `BrokerHttpServer`) and `/internal/admin-context/resolve` return
a service envelope `{ result, cache: { d, u, complete } }`. The caller merges it into its
`DependencyScope`. A response without an envelope (a service without cache support) →
`complete = false`.

### 6.6. Resetting L0 after a write in the same request

The shared contract `CacheSession.afterWrite()` is called after any successful write initiated by
the request:

- return of a workflow result in `ServiceBroker.runWorkflow` (`ServiceBroker.ts:316`) and waiting
  for the result after `startWorkflow` on the initiator's side;
- completion of a direct workflow (6.4).

`afterWrite()`: increments `session.generation`, clears the version snapshot and the memo, and calls
`clearAll()` on all of the request's DataLoaders (the `Loader` registry is registered in
`CacheSession` when the context is created).

The generation protects against loads that started before a write and finished after it:

- every read (`get`, `fill`, `getMany`, DataLoader batch) records the `generation` at start;
- `memoPut(key, r)` writes to the memo only if the recorded generation equals the current one; a
  result of a previous generation is returned to the call that was waiting for it (it started before
  the write), but it does not go into L0 and is not given to subsequent reads;
- step 2 of algorithm 5.1 accepts only entries of the current generation;
- DataLoader: `CachedLoader` compares the generation at batch start with the current one and does
  not put results of a previous generation into its cache (`loader.prime` is not called; the key is
  removed via `clear(key)`).

A complete result of a previous generation is filtered out by `validDeps` if the new snapshot
observes changed versions. The generation prevents writing an old result into the new memo
regardless of version visibility; this rule also covers incomplete results that are not checked with
`validDeps`.

## 7. The `@zaytra/cache` package (`packages/cache`)

```
packages/cache/src/
  tags.ts                    defineCacheTags, CacheTag, format and escaping
  query.ts                   defineCachedQuery
  keys.ts                    canonicalJson, argsHash (sha256 → base64url[0..22])
  codec.ts                   superjson, plain objects only, size limit
  envelope.ts                envelope {result, cache:{d,u,complete}} and its validation
  project/CacheStore.ts        read(key, declared), readVersions(tags), initTags, write, bumpTags
  project/UpstashCacheStore.ts @upstash/redis { enableAutoPipelining: true }, 150 ms timeout, breaker, lua option
  project/MemoryCacheStore.ts  deterministic store for tests (controlled delays and race points)
  l1/ProcessCache.ts         lru-cache by bytes, TTL = min(ttl, u − now)
  session/CacheSession.ts    L0: snapshot, memo, loaders, afterWrite
  scope/InvalidationScope.ts ALS collector of write tags
  scope/DependencyScope.ts   ALS collector of {d, u, complete}
  flight.ts                  single-flight by flightKey (5.2)
  cacheable.ts               @Cacheable, CacheableOptions (4.4.1)
  Cache.ts                   get / getMany / depend / expireAt / invalidate
  metrics.ts, shadow.ts
```

Query definition:

```ts
export const projectByName = defineCachedQuery({
  service: "project",
  name: "project.byName",
  version: 1,
  scope: "global", // "global" | "organization" | "project", from the verified context
  vary: [], // "locale" | "user"
  args: (name: string) => ({ name }),
  tags: (_scope, { name }) => [projectTags.projectName(name)],
  ttlSeconds: 600,
  l1: { maxBytes: 8 * 1024 * 1024 },
  cacheNull: true,
});
```

All cached queries in this iteration check tags and `validUntil`; no consistency-mode field is
introduced.

## 8. Reference 1: project (project)

### 8.1. Tags

| Tag                                    | Invalidated by                                                                                           |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `project:project:{id}`                 | any change to the project row and owned data (integrations, locales, address, brand, settings), deletion |
| `project:projectName:{name}`           | create with this name, name change (old and new), deletion, any change to the project with this name     |
| `project:organizationProjects:{orgId}` | create/delete/name change of an organization's project                                                   |

### 8.2. Queries

| Query                    | Key        | Declared tags        | Dynamic                                                    |
| ------------------------ | ---------- | -------------------- | ---------------------------------------------------------- |
| `project.project.byName` | name       | `projectName:{name}` | `depend(project:{id})` before reading integrations/locales |
| `project.project.byId`   | id, orgId? | `project:{id}`       | —                                                          |

The correctness of `byName` rests on `projectName:{name}`: all project writers invalidate
`projectName:{current name}` together with `project:{id}`. `depend(project:{id})` is needed for
composition.

### 8.3. Reads

1. `GetCurrentProjectScript`, `GetProjectByIdScript` → `cache.get(...)`.
2. `ProjectLoader` → `createCachedLoader(projectById, ids => repository.project.getByIds(ids))`,
   only for the vertical scenario; the generic `createCachedLoader` is published in stage 5.
3. `Kernel.runScript`: scripts with `static readonly readOnly = true` run without `txManager.run`;
   both scripts are marked. `loadIntegrations` is a `Promise.all` outside a transaction.

### 8.4. Writes

| Path            | Where                                                                                                                                                                              | Tags                                                                                                            |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `projectCreate` | `ProjectCreateWorkflow.ts:189,194`                                                                                                                                                 | `projectName:{name}`, `organizationProjects:{org}`                                                              |
| `projectUpdate` | `ProjectRepository.update` (`:393`, `previousName` from the result, 6.1) and owned-data repositories from `applyOperation` (`ProjectUpdateWorkflow.ts:233`, `touchProject` helper) | `project:{id}`, `projectName:{old}`, `projectName:{new}` on change, `organizationProjects:{org}` on name change |
| `projectDelete` | `ProjectRepository.delete` (`:471`) from `ProjectDeleteWorkflow.ts:83`                                                                                                             | `project:{id}`, `projectName:{name}`, `organizationProjects:{org}`                                              |

## 9. Reference 2: user, session, access (IAM)

### 9.1. Tags

| Tag                 | Invalidated by                                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `iam:session:{sid}` | session revocation                                                                                                  |
| `iam:user:{uid}`    | profile, email, `admin`, deletion                                                                                   |
| `iam:org:{orgId}`   | membership, `user_role`, roles, `casbin_rule`, owner, organization change/deletion, project access provision/remove |

### 9.2. Queries

| Query                  | Key                  | Tags                          | `validUntil`                                                                                                                                    |
| ---------------------- | -------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `iam.session.validate` | (uid, sid)           | `session:{sid}`, `user:{uid}` | `expireAt(session.expiresAt)`; if the found session has `expiresAt IS NULL` → now+30 s                                                          |
| `iam.user.byId`        | uid                  | `user:{uid}`                  | ttl                                                                                                                                             |
| `iam.org.member`       | (orgId, uid)         | `org:{orgId}`                 | ttl                                                                                                                                             |
| `iam.org.permissions`  | (orgId, uid, domain) | `org:{orgId}`                 | ttl; `findUserRole`+`findRoleById` in a single JOIN                                                                                             |
| Casbin enforcer        | orgId                | `org:{orgId}`                 | L1 only (the object is not serializable); before use, `valid()` against the request's snapshot, otherwise rebuild; fixes the bug from section 2 |

All IAM queries are declared with `cacheNull: false`. A missing or expired session, a missing user
and a missing membership are returned to the caller but are not written to either L1 or L2 (in L0
only for a repeated access within the same request). This is consistent with the ban on caching
denials (10, item 5) and makes better-auth inserts (6.4) safe without invalidation.

### 9.3. `AdminContextResolver`

```ts
const payload = verifyJwtLocally(token);                  // signature, iss, aud, exp
cache.expireAt(payload.exp * 1000);
const [session, project] = await Promise.all([
  cache.get(sessionValidate, payload.sub, payload.sid),
  input.projectName ? broker.call("project.getCurrentProject", { name }) : null,  // envelope 6.5
]);
const [member, permissions] = await Promise.all([...]);
return envelope(context);                                 // {result, cache:{d,u,complete}}
```

`parseResolvedAdminAccessContext` (`packages/request-context/src/adminAccessContext.ts:100`) and the
gateway client validate the envelope.

### 9.4. Writes

| Path                                                                   | Mechanism                                                                                                                                                                                 | Tags                                    |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| profile                                                                | `userUpdateProfile` `@TransactionalStep` (`UserUpdateProfileWorkflow.ts:81`)                                                                                                              | `user:{uid}`                            |
| `signOut`, `revokeSession`, `revokeAllSessions`, `revokeOtherSessions` | direct workflow `iam.sessionRevoke` (6.4)                                                                                                                                                 | `session:{sid}` of each deleted session |
| access                                                                 | the workflows from section 2; `@Invalidates` on the `OrganizationRepository`/`CasbinService` methods that write `organization_member`, `user_role`, `role`, `casbin_rule`, `organization` | `org:{orgId}`                           |
| project access provision/remove                                        | new IAM workflows (9.5) instead of direct `runScript` in broker actions                                                                                                                   | `org:{orgId}`                           |

### 9.5. Project access: from broker actions to IAM workflows

Currently `iam.provisionProjectAccess` and `iam.removeProjectAccess`
(`services/iam/src/actions/index.ts:325-360`) run
`ProjectAccessProvisionScript`/`ProjectAccessRemoveScript` via `kernel.runScript`: an ordinary
`TransactionManager` transaction in the IAM process, not a `@TransactionalStep`. Calling them from a
project workflow via `broker.call` (`ProjectCreateWorkflow.ts:219-240`: provision and the remove
compensation; `ProjectDeleteWorkflow.ts:118-120`: remove) does not make the IAM transaction a
durable step. Once `@Invalidates` is introduced, these paths would fail with
`CACHE_INVALIDATION_OUTSIDE_WORKFLOW`.

Changes (stage 3, before `@Invalidates` is enabled in IAM):

1. IAM workflows `iam.projectAccessProvision` and `iam.projectAccessRemove` (`execution: "direct"`,
   owned by IAM): a `@TransactionalStep` with the script + `#cache` delivery (6.3.1); the result is
   the existing `ProvisionProjectAccessResult`/`RemoveProjectAccessResult`.
2. Project calls them via `broker.runWorkflow` from the existing `@SideEffectStep`s/compensations of
   `projectCreate`/`projectDelete`; waiting for the result includes the IAM invalidation delivery.
3. Idempotency: the IAM workflow ID is derived deterministically from the calling step:
   `${callerWorkflowId}:${callerStep}:projectAccess(Provision|Remove)` (idempotency context
   `source: "workflow"`); a retry of the project step after a failure returns the result of the same
   IAM workflow. The scripts are already idempotent in terms of data (rule inserts use
   `onConflictDoNothing`, `CasbinService.ts:255-261`).
4. The broker actions `provisionProjectAccess`/`removeProjectAccess` are removed together with their
   process-local `invalidateEnforcer`/`authCache.*`.

### 9.6. Inventory of IAM writes outside workflows

Before `@Invalidates` is enabled in IAM (stage 3), all write paths to the pinned tables (`session`,
`user`, `organization`, `organization_member`, `user_role`, `role`, `casbin_rule`) are moved into
`@TransactionalStep`. Known: session revocation (6.4), project access (9.5). To check separately:
`createApplication`, `deleteServiceLinkedApplication`, `deleteServiceLinkedApplicationUser`
(`actions/index.ts:475,779,852`): whether they write `role`/`casbin_rule`/`organization_member`; all
`@Transactional` methods of IAM repositories called from resolvers and HTTP plugins. better-auth
writes from the closed list in 6.4 are excluded from the move. The completeness criterion: the
architecture check 12.4 (writes to the pinned tables only from `@TransactionalStep`, except for the
list in 6.4) passes for IAM and project.

`CasbinService.invalidateEnforcer` and `AuthorizationCache` are removed.

## 10. Reference 3: admin context in the gateway

```ts
export const adminContextQuery = defineCachedQuery({
  // packages/request-context
  service: "gateway",
  name: "admin.context",
  version: 1,
  scope: "global",
  // Key: (tokenHash, organizationId, projectName). sub and sid are part of the arguments for tags,
  // but they are uniquely determined by the token and add nothing to argsHash.
  args: (
    token: { hash: string; sub: string; sid: string },
    organizationId: string,
    projectName: string | null,
  ) => ({ tokenHash: token.hash, sub: token.sub, sid: token.sid, organizationId, projectName }),
  tags: (_s, a) => [iamTags.session(a.sid), iamTags.user(a.sub)],
  ttlSeconds: 30,
  l1: { maxBytes: 32 * 1024 * 1024 },
});
```

1. `tokenHash = sha256(token)`; `sub`, `sid`, `exp` from the payload without verifying the signature
   (the key is the token itself; the signature is verified by IAM on fill).
   `cache.expireAt(exp * 1000)`.
2. `cache.get(adminContextQuery, ...)`; on a miss, IAM resolve; the envelope is merged into the
   entry (`d` from IAM + project, `u` = minimum with `session.expiresAt` and `exp`, `complete`).
3. Single-flight per 5.2: parallel requests of an Admin page wait for a single fill, but each checks
   the result against its own snapshot.
4. JWS signing on every request (`jti = requestId`).
5. Denials are not cached at any level (L0 except for a repeated access within the same request, L1,
   L2): neither 401 nor 503. The current IAM returns the same 401 (`ADMIN_CONTEXT_INVALID`) both for
   an invalid JWT/session and for a missing project/membership; a negative entry keyed by
   `tokenHash` would block projects accessible with this token, and one keyed by the full key would
   outlive the granting of access. Negative caching of authorization denials (full context key +
   invalidatable dependencies `iam:org`, `project:projectName`) is a separate task outside this
   iteration.
6. Breaker open → the current path without a cache.

Hot path: L1 hit → 1 `MGET` of 3–6 tag versions → signing. No IAM and no database.

## 11. Configuration and deployment

```yaml
cache:
  mode: ${CACHE_MODE:-off} # off | shadow | on; enabled explicitly (stages 3–4)
  namespace: ${ZAYTRA_COMMIT}
  upstash_url: ${UPSTASH_REDIS_REST_URL}
  upstash_token: ${UPSTASH_REDIS_REST_TOKEN}
  request_timeout_ms: 150
  default_ttl_seconds: 600
  max_entry_bytes: 262144
  max_deps: 64
  clock_skew_ms: 1000
  l2_validation: client # client | lua
  shadow_sample_rate: 1.0
  breaker: { failure_threshold: 5, open_ms: 5000 }
```

- `packages/service-config/src/schema.ts`: the `cache` section; `CacheModule` in `service-runtime`.
- `deploy/environments/stage/application.yml`: `gateway-admin` among the consumers of
  `UPSTASH_REDIS_REST_*`.
- Upstash: region `eu-central-1`, eviction enabled.

## 12. Verification

### 12.1. Metrics

`cache_requests_total{service,query,level,result=hit|miss|invalid|expired|bypass|incomplete}`,
`cache_flight_rejoin_total` (a waiter rejected a flight's result), `cache_fill_duration_seconds`,
`cache_l2_request_duration_seconds{op}`, `cache_l2_rtt_per_request`, `cache_entry_bytes`,
`cache_invalidation_attempts_total`, `cache_invalidation_retry_total`,
`cache_invalidation_pending_workflows` (the number of `cache.deliverInvalidation` in `PENDING` for
longer than 60 s), `cache_dependency_conflict_total`, `cache_breaker_state`,
`cache_reconciler_last_run_age_seconds`. Alerts: `cache_invalidation_pending_workflows > 0`, p95 L2

> 20 ms, `cache_reconciler_last_run_age_seconds` > 7 days (the catch-up pass window, 6.3.2).

### 12.2. Shadow mode

`mode=shadow`: a hit returns a fresh load and compares it with the cached value (canonical JSON); a
mismatch → `cache_shadow_mismatch_total{query}` + a log entry with the key and `d`. Shadow is only a
diagnostic for missed invalidations: it returns fresh data and therefore hides errors in serving
from the cache. Correctness acceptance is only E2E in `mode=on` (section 14, stages 3–4).

### 12.3. Deterministic race tests (`MemoryCacheStore` with controlled points)

The tests verify the algorithms on a controlled store: versions are visible to reads after a write
unless the scenario specifies otherwise. Their results do not establish a guarantee of immediate
visibility in Upstash.

| #    | Scenario                                                                                                                                                                          | Expectation                                                                                                                                                                                                                              |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1   | A starts a fill (old versions) → a mutation invalidates → B starts and joins                                                                                                      | B rejects A's result (a different `flightKey` or `valid(r)=false`) and reads fresh data                                                                                                                                                  |
| R2   | invalidation during a fill                                                                                                                                                        | the entry is stored with the old version; a get that observes the new version is a miss                                                                                                                                                  |
| R3   | composite entry; the nested session expires before the parent's `ttl`                                                                                                             | after `u` the parent is invalid at L0/L1/L2                                                                                                                                                                                              |
| R4   | moving L2 → L1 → L0                                                                                                                                                               | `u` does not increase                                                                                                                                                                                                                    |
| R5   | a nested read went through bypass (breaker)                                                                                                                                       | parent `complete=false`, not written to L1/L2, the flag reached the gateway                                                                                                                                                              |
| R6   | broker response without an envelope                                                                                                                                               | `complete=false`                                                                                                                                                                                                                         |
| R7   | a write in a request → a read in the same request                                                                                                                                 | `afterWrite` reset, DataLoader cleared, the value is new                                                                                                                                                                                 |
| R8   | eviction of `t:{tag}`                                                                                                                                                             | miss, `SET NX` of a new version                                                                                                                                                                                                          |
| R9   | `touch` outside a workflow                                                                                                                                                        | `CACHE_INVALIDATION_OUTSIDE_WORKFLOW`                                                                                                                                                                                                    |
| R10  | process crash after a transactional step commits, before `#cache`                                                                                                                 | recovery runs `#cache`; the workflow result is unavailable until then; the transaction is not repeated                                                                                                                                   |
| R11  | Redis unavailable for N minutes during `#cache`                                                                                                                                   | `cache.deliverInvalidation` and the parent stay `PENDING`, no error is stored in a checkpoint, compensation is not started; after Redis recovers, delivery completes and the parent returns its result; `recordStep` ran before `#cache` |
| R11a | process crash during the delivery loop                                                                                                                                            | the regular recovery (`PENDING`) continues the loop from step N+1                                                                                                                                                                        |
| R11b | parent timeout/cancellation while waiting for delivery                                                                                                                            | the parent is `CANCELLED`, the body got `DBOSWorkflowCancelledError`, compensation is not started, the child delivery completes                                                                                                          |
| R12  | repeated `signOut` of an already revoked session                                                                                                                                  | the same workflow by idempotency, `#cache` ran                                                                                                                                                                                           |
| R12a | `revokeOtherSessions` → sign-in from a new device → repeated `revokeOtherSessions` with a new mutation key                                                                        | the second call is a new workflow; the new session is revoked and its token is rejected                                                                                                                                                  |
| R13  | Upstash unavailable during the version check                                                                                                                                      | bypass, L1 is not used                                                                                                                                                                                                                   |
| R14  | the same tag arrives in `d` with different versions from two nested reads                                                                                                         | `conflict`, the entry is neither stored nor shared, the value is returned immediately without caching, no repeated fill                                                                                                                  |
| R15  | A fills the gateway context, the nested project is read via bypass (`complete=false`) → the project is deleted, the mutation completes → B joins A's flight                       | B does not get A's result, performs its own load and sees the deletion                                                                                                                                                                   |
| R16  | incomplete result in L0                                                                                                                                                           | returned again only within the same request; removed by `afterWrite()`; never goes into L1/L2                                                                                                                                            |
| R17  | a request to an inaccessible project, then with the same token to an accessible one                                                                                               | the second request succeeds (denials are not cached)                                                                                                                                                                                     |
| R18  | denial due to missing membership → role assignment completes → new request                                                                                                        | the new request succeeds                                                                                                                                                                                                                 |
| R19  | two operations of the same method in one workflow (`projectUpdate` with two `applyOperation`s) → a project read between them fills the cache → check after the mutation completes | different `deliveryId`s; after the mutation the value reflects the second operation                                                                                                                                                      |
| R20  | long request: incomplete context in L0, `u` expires during the request                                                                                                            | a repeated read in the same request does not return the value (`fresh` = false); a load is performed                                                                                                                                     |
| R21  | load started → `afterWrite()` → load finishes                                                                                                                                     | the result is returned to the waiting call but does not go into L0/DataLoader of the current generation; the next read sees the write                                                                                                    |
| R22  | parent cancelled right after a transactional step commits, before delivery starts                                                                                                 | the reconciler starts `cache.deliverInvalidation` with the `deliveryId` from `transaction_completion` within the interval; a repeated start does not create a second workflow                                                            |
| R23  | `projectCreate` → `iam.projectAccessProvision` (durable) and the `iam.projectAccessRemove` compensation                                                                           | the `iam:org` invalidation is delivered before the result; a retry of the project step returns the same IAM workflow                                                                                                                     |
| R24  | the format of `transaction_completion.output` on the installed DBOS version                                                                                                       | the reconciler deserializes the envelope and gets `tags`/`deliveryId`                                                                                                                                                                    |
| R25  | `@Cacheable` without options outside a transaction and workflow; then `cache: "no-store"`                                                                                         | the first read is cached; `no-store` reads the source and does not overwrite the cache                                                                                                                                                   |
| R26  | `@Cacheable` options not immediately after the key arguments                                                                                                                      | `CACHEABLE_SIGNATURE` when the class is loaded                                                                                                                                                                                           |
| R27  | `@Cacheable` inside a transaction of its own `txManager` outside a workflow (new, nested, outer); then inside a transaction of another manager                                    | in its own transaction every read is live and the cache is not overwritten; in another manager's transaction the cache is used                                                                                                           |
| R28  | `cache: "no-store"` inside a parent's fill                                                                                                                                        | versions of the declared tags are merged into the parent; the parent is `complete`                                                                                                                                                       |
| R29  | a broker call to another runtime from a workflow, from `Cache.noStore`, and from the caller's transaction                                                                         | from a workflow and from `noStore` the receiver reads live data; the caller's transaction is not propagated, so the cache is used                                                                                                        |
| R30  | `Cache.noStore()`: sequential, parallel, `setTimeout`/`setImmediate` calls                                                                                                        | all reads are live; after leaving the scope, the cache is used                                                                                                                                                                           |

R25–R30 are implemented in
`packages/service-runtime/src/cache/__tests__/CacheableLiveReads.spec.ts`.

### 12.4. Architecture checks

- tags of service X are invalidated only by the code of service X;
- writes to the pinned tables (project*, session, user, organization_member, user_role, role,
  casbin_rule, organization) happen only in methods with `@Invalidates` and only from a
  `@TransactionalStep`. The only exception is the closed list of better-auth writes from 6.4
  (inserting `session`, extending `session.expiresAt`, sign-up/verification inserts); new items are
  added to the list only together with a justification of why invalidation is not needed;
- a ban on calls to the mutating API of the platform better-auth and on mounting its `auth.handler`
  (6.4).

### 12.5. E2E (`on` mode)

Data-change scenarios check the result after the checked clients observe the updated tag versions.
The wait time is measured; the test timeout serves as a diagnostic limit for the run, not as a
promise of a maximum delay or of success of the first request after a mutation.

1. Member removal → the user's admin request gets `ADMIN_CONTEXT_INVALID`.
2. Role change `read` → `write` → a mutation with the new permissions is allowed.
3. Role policy change → permissions of all holders are updated (the Casbin bug).
4. `signOut` → the same token is rejected; `revokeOtherSessions` → the other tokens are rejected.
5. Project rename → the old `x-project-name` is rejected, the new one works.
6. Project deletion → a context with its name is rejected.
7. Profile change → `me`/`user` returns the new fields.
8. Two gateway replicas return the same result after detecting the updated versions.
9. A session with a short `expiresAt` (fixture) → after expiry the context is rejected without
   invalidation.

### 12.6. Measuring the effect

Before/after on stage: p50/p95 of an admin request at the gateway, SQL per request
(`pg_stat_statements`), calls to `/internal/admin-context/resolve` per request,
`cache_l2_rtt_per_request`, hit ratio.

## 13. Fault tolerance

| Situation                       | Behavior                                                                                                                                                                                                                 |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Upstash unavailable/slow        | breaker → bypass (L1 is not used without validation); parents `complete=false`                                                                                                                                           |
| Invalidation fails              | the child `cache.deliverInvalidation` retries indefinitely in `PENDING` (6.3.1); the mutation does not complete until delivery; alert on `cache_invalidation_pending_workflows`; no terminal `ERROR` and no compensation |
| Crash after commit              | DBOS recovery completes `#cache` (R10)                                                                                                                                                                                   |
| Eviction in Upstash             | miss (R8)                                                                                                                                                                                                                |
| Deploy                          | new `ns`, tags shared                                                                                                                                                                                                    |
| Clock skew                      | `clock_skew_ms`; NTP on nodes is checked in stage 0                                                                                                                                                                      |
| Mutation cancelled after commit | the reconciler completes delivery (6.3.2, R22)                                                                                                                                                                           |

### 13.1. Operational cost: Redis is required for mutations to complete

The solution makes Upstash a dependency of **writes**, not only reads: a mutation with invalidatable
tags will not return a result until the invalidation is delivered. Consequences that must be
accepted explicitly and measured in prototype 0b:

| Effect                    | Mechanics                                                                                                                                                         | Estimate / limit                                                                                                                                                                                                                                                    |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Holding queue slots       | parents in `aggregate_mutations` (32 globally, 1 per aggregate: `packages/service-config/src/aggregate-queue.ts:14-22`) stay `RUNNING` while waiting for delivery | if Redis is unavailable for more than a few seconds, the mutation queue of all services fills up and stalls; mutations of a single aggregate stall immediately                                                                                                      |
| Accumulation of workflows | one `cache.deliverInvalidation` per transactional step with tags; each loop writes a step and `DBOS.sleep` to the system database                                 | with an outage of T minutes and a mutation rate of R/min, up to R·T pending deliveries, each writing ~2 records (step + `sleep`) every 30 s after the backoff ramp-up; the prototype measures the actual growth of `operation_outputs` and the system database size |
| Client behavior           | an Admin mutation waits for the workflow result; the client/gateway HTTP timeout expires earlier                                                                  | the client gets a timeout error even though the data is committed; a retry with the same idempotency key (`admin-aggregate-mutations.md`) returns the outcome after delivery; verify for each reference mutation                                                    |
| Recovery                  | after Redis returns, all pending deliveries complete within the backoff interval (≤ 30 s)                                                                         | peak load on Upstash equals the number of accumulated deliveries                                                                                                                                                                                                    |

Decision required before stage 2 (based on the results of 0b): accept "Upstash unavailability stops
mutations" with the listed effects, or choose another policy (for example, a limit on the parent's
wait with a `CACHE_INVALIDATION_PENDING` error to the client while delivery continues in the
background; this frees the queue slot but leaves the data committed without a successful response).
The plan's default is the former.

## 14. Stages

| #   | Stage                      | Content                                                                                                                                                                                                                                      | Done when                                                                                                                                                       |
| --- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0   | Measurement                | Upstash region, p50/p95 of REST and `EVALSHA` from the Vultr `fra` node, NTP on nodes, baseline metrics 12.6                                                                                                                                 | p95 REST ≤ 10 ms; `l2_validation` chosen                                                                                                                        |
| 0b  | Durable delivery prototype | a separate branch on workflow-runtime: `deliveryId`, `cache.deliverInvalidation` with `timeoutMS: null`, `NON_COMPENSABLE`, a reconciler based on `transaction_completion`; a test bench with switchable Redis; measurement 13.1             | the DBOS properties from 6.3.1 are confirmed; R10, R11, R11a, R11b, R19 (workflow level), R22, R24 are green; the 13.1 decision is made                         |
| 1   | Contract and core          | section 3 in `specs/docs/patterns/caching.md` (draft); `@zaytra/cache` (sections 4–5, 7)                                                                                                                                                     | R1–R8, R13–R16 are green                                                                                                                                        |
| 2   | Durable invalidation       | moving prototype 0b into workflow-runtime/service-runtime: 6.2, 6.3 (including the `@Workflow` change: DBOS cancellation and `NON_COMPENSABLE` without compensations), 6.6 (generation), `recordStep` order, reconciler; broker envelope 6.5 | R9–R11, R11a, R11b, R19–R22, R24 are green                                                                                                                      |
| 3   | Vertical scenario          | inventory 9.6; IAM workflows for project access (9.5) and session revocation (6.4) **before** enabling `@Invalidates`; project project (8), IAM (9), gateway (10), secrets, metrics                                                          | check 12.4 passes for IAM and project; **e2e 1–9, R12, R12a, R17–R18, R23 are green in `mode=on`** (CI); additionally an e2e run in `shadow` with no mismatches |
| 4   | Enablement                 | stage: first `shadow` (collecting mismatches on real traffic), then `on`, measurement 12.6                                                                                                                                                   | on stage, e2e 1–9 are green again in `on`; no shadow mismatches and no alerts; target metrics                                                                   |
| 5   | Generalization             | `@Cached`, `createCachedLoader` in `graphql-resolver`, ESLint `zaytra/cached-no-context`, removal of the old `@Cache`/`getCache`/`cache-manager`, final `caching.md`, update of `dataloader.md`/`repository.md`                              | all services build, the document is accepted                                                                                                                    |

## 15. Risks and open questions

1. Upstash REST latency determines the benefit; stage 0 is blocking.
2. Cost of Upstash commands: the tag check is an `MGET` of versions per request on an L0 miss.
3. The `user.admin` flag: no change path was found in the code → a workflow with
   `@Invalidates(user)` is needed; manual database edits are not allowed or require manual
   invalidation of the tag.
4. Size of `deps` of composite entries: `max_deps = 64`; exceeding it → `complete=false`.
5. Application-auth (application user sessions, `revokeSessionsOnPasswordReset`) is not part of this
   iteration; caching application sessions requires an equivalent of 6.4 for internal better-auth
   deletions.

## 16. Removed

- `BetterAuthUserRepository.signOut` (unused).
- `CasbinService.invalidateEnforcer`, `services/iam/src/cache/AuthorizationCache.ts`.
- The `@Transactional` implementations of session revocation in `AuthSessionRepository` (they move
  into `iam.sessionRevoke`).
- The transaction around project read scripts (`Kernel.runScript`).
- Stage 5: `packages/graphql-resolver/src/decorators/Cache.ts`, `BaseType.getCache()`, the 10
  `getCache()` stubs, `cache-manager` in the services' `Kernel`.
