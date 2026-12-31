# Audit service business logic coverage review

> Historical review of the schema before the flat Admin GraphQL release. The current contract
> uses `Query.auditEntries` with `where.targetId`, `Query.auditActivityLog` and
> `Mutation.auditCommentCreate`. See [[specs/docs/adrs/admin-graphql]].


Static review date: 2026-08-24.

## Scope and method

The review covers one event ingestion workflow and four query fields from
`specs/canonical/services/audit/`:

- ingestion of change history events;
- `Query.auditQuery`;
- `AuditQuery.auditEntry`;
- `AuditQuery.auditEntries`;
- `AuditQuery.timeline`.

For each item, its own canonical requirements, GraphQL schema, resolver, domain parser, repository,
migrations and existing tests were compared. The status "implemented statically" means only that the
corresponding path exists in the code; it does not replace verification of public behaviour.

The five target specifications define 34 own business rules and 73 acceptance scenarios. The
composite `query.md` adds 7 cross-cutting rules and 7 scenarios that partly repeat the contracts of
specific fields. Through `Query.auditQuery`, 13 shared resolver and tenant isolation rules and 14
scenarios are also included. No specification had a verified result at review time.

No tests referencing the 73 own `SC-*` were found in `services/audit` or the current `e2e/tests`.
Therefore the confirmed acceptance coverage is **0 of 73**, and no workflow/query is currently ready
to be marked `verified`.

## Overall assessment

| Workflow/query            | Own BR / SC | Contract coverage           | Static implementation                                                 | Acceptance | Result    |
| ------------------------- | ----------: | --------------------------- | --------------------------------------------------------------------- | ---------- | --------- |
| Event ingestion           |     13 / 25 | Full for the accepted scope | 9 rules are traceable, 4 require implementation                       | 0 / 25     | Not ready |
| `Query.auditQuery`        |       4 / 8 | High                        | The main path exists, the shared resolver contract is partly followed | 0 / 8      | Not ready |
| `AuditQuery.auditEntry`   |      5 / 10 | High                        | All 5 rules are traceable                                             | 0 / 10     | Not ready |
| `AuditQuery.auditEntries` |      7 / 19 | Full for the accepted scope | 5 rules are traceable, interval and snapshot require implementation   | 0 / 19     | Not ready |
| `AuditQuery.timeline`     |      5 / 11 | Full for the accepted scope | 4 rules are traceable, snapshot requires implementation               | 0 / 11     | Not ready |

## Blocking findings

### 1. There is no executable evidence for any own scenario

The canonical specs describe the happy path, errors, tenant isolation, idempotency and pagination,
but none of the 73 scenarios is linked to a current acceptance test. The absence of checks for the
following is especially critical:

- untrusted delivery and non-retryable `AUDIT_EVENT_REJECTED`;
- identical and conflicting replay of the same event ID;
- rollback after a write error for an entry, operation or target;
- denial without `project.audit:read` and organization/project isolation;
- corrupted and incompatible Global IDs;
- forward and backward pagination, cursor binding and an identical `totalCount`;
- absence of `MASKED`/`OMITTED` values in the GraphQL response.

Readiness requires a separate current e2e spec for the public Admin API and ingestion checks at the
event delivery boundary. Each test must contain an existing `SC-*`, check the public result and the
absence of unwanted state.

### 2. The subject sequence conflict is defined but not yet proven

`BR-p6r1` now pins the sequence to the scope `organizationId + subject type + subject ID`, allows
out-of-order delivery and treats a different event ID with an already taken sequence as an immutable
conflict. The database constraint matches this decision, but `SC-y8n3` and `SC-n4d8` are not yet
automated.

### 3. Tenant provenance is defined, but the ownership check is not implemented

`BR-h3k7` now requires treating organization/project as a single tenant identity and confirming
project ownership before writing. The current parser only checks that two project IDs match and does
not perform an ownership check. `SC-v5m2` and `SC-c7q4` need to be implemented, together with an
explicit dependency on the authoritative source of project ownership.

### 4. The `changes` semantics are defined but have no acceptance coverage

`BR-d4t6` now explicitly allows an empty `changes`, independent absence of `before`/`after` and a
repeated path, requires preserving the order and forbids reconstruction. This matches the existing
producers, but `SC-g9v2` and `SC-r2w8` do not yet prove the behaviour at the public boundary.

### 5. The retention contract is accepted as indefinite storage but is not verified

`BR-k7f4` pins the absence of a deletion period and of automatic cleanup until a separate accepted
retention feature appears. The current write path does not set `retention_until`, but `SC-z3m6` and
the absence of background deletion are not yet confirmed by an acceptance test.

### 6. The included shared resolver contract is not fully followed

`QueryResolver.ts` manually duplicates GraphQL args with the `EntryArgs`, `ConnectionArgs` and
`TimelineArgs` interfaces, although generated types already exist. Namespace and connection
resolvers are created with a direct `new` rather than through a single `this.resolvers`. This
diverges from the included `BR-1328` and `BR-6aed` of the shared contract. The public business
semantics are mostly preserved, but the effective canonical composition cannot be considered
implemented.

### 7. `query.md` keeps duplicated cross-cutting rules

Seven library rules repeat authorization, tenant isolation, entry mapping, pagination, filters,
timeline and Global ID validation, which are already defined in detail in separate feature specs.
The requirements remain valid and have stable IDs, but with further contract changes they need to be
updated in sync or removed from the library through a separate deliberate lifecycle change.

## Readiness criteria: ingestion of change history events

| Rule                                | Static assessment                    | Readiness criterion                                                                                                                                  |
| ----------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BR-q2m7` — audit envelope only     | Implemented                          | `SC-p4c8` and `SC-a9w5` prove a skip without state and exactly one complete projection for a valid event.                                            |
| `BR-b8k4` — trusted delivery        | Implemented                          | `SC-t6m3` checks the caller and idempotency key, `AUDIT_EVENT_REJECTED`, `retryable: false` and the absence of records.                              |
| `BR-n5v9` — consistent identity     | Implemented                          | `SC-f2y7`, `SC-n8r4`, `SC-u4p6` and `SC-b7v2` check mismatches, version/kind, positive sequence and actor normalization before writing.              |
| `BR-h3k7` — tenant identity         | Ownership check not implemented      | `SC-v5m2` and `SC-c7q4` check a confirmed organization/project pair and the same fail-closed result for a missing/foreign project.                   |
| `BR-x3c6` — order of operations     | Implemented                          | `SC-x5d9` and `SC-b3k6` check sorting, uniqueness of positions and the absence of partial state.                                                     |
| `BR-f7r2` — value states            | Implemented for the main value form  | `SC-q7h2`, `SC-j4v8` and `SC-m5c1` check `VISIBLE`, hidden data, `null` and rejection of non-canonical JSON.                                         |
| `BR-d4t6` — changes semantics       | Implemented                          | `SC-g9v2` and `SC-r2w8` check an empty list, absent values, a repeated path and order preservation without reconstruction.                           |
| `BR-m2z5` — sanitised envelope only | Implemented statically               | `SC-q8c6` checks that the raw payload and actor snapshots do not end up in Audit storage or the Admin API.                                           |
| `BR-w4p8` — event ID replay         | Implemented for event ID             | `SC-e9s5`, `SC-w6g3` and a new subject-sequence conflict scenario pass with concurrent and sequential delivery.                                      |
| `BR-p6r1` — subject sequence        | Implemented by a database constraint | `SC-y8n3` and `SC-n4d8` check a conflict with a different event ID, out-of-order delivery and allowed gaps.                                          |
| `BR-j9d5` — atomic projection       | Implemented by a transaction         | `SC-c2u7` checks the rollback of each stage, and `SC-f3k9` checks target deduplication without losing operations.                                    |
| `BR-l6s3` — append-only             | Implemented by triggers              | `SC-m8z4` checks that update/delete is forbidden for all three tables; the retention policy is explicitly accepted and does not contradict the rule. |
| `BR-k7f4` — indefinite storage      | Implemented statically               | `SC-z3m6` checks the absence of a period, cleanup and retention API fields after the source state is deleted.                                        |

The workflow is ready when all thirteen rows are satisfied, all 25 scenarios pass, and a repeated
run creates no duplicates.

## Readiness criteria: `Query.auditQuery`

| Rule                                 | Static assessment                                 | Readiness criterion                                                                                                                    |
| ------------------------------------ | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `BR-a7k2` — confirmed Admin context  | The middleware path exists                        | `SC-f4m8` and `SC-q9u3` return `UNAUTHENTICATED` before args decoding and the repository read.                                         |
| `BR-n6r4` — tenant only from context | Implemented                                       | `SC-c8p1` and `SC-y5h7` do not pick a fallback project and do not reveal another tenant's history.                                     |
| `BR-t3w9` — `project.audit:read`     | Implemented by TypePolicy for namespace and entry | `SC-b2d6` and `SC-m7x4` check deny before read and the project-scoped permission for all three nested fields and the Federation entry. |
| `BR-k5c8` — read-only namespace      | Implemented                                       | `SC-r1n9` confirms that entries are not read for a namespace-only query, `SC-u6g2` — no records and events after a repeated read.      |

The query is ready when all eight scenarios pass, the deny path runs no SQL, and the resolver uses
the generated args and the single registry according to the effective shared contract.

## Readiness criteria: `AuditQuery.auditEntry`

| Rule                               | Static assessment | Readiness criterion                                                                                                         |
| ---------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `BR-d8f3` — `AuditEntry` Global ID | Implemented       | `SC-z2k6` and `SC-h5p1` check namespace/type, reject before SQL and no fallback to the raw event ID.                        |
| `BR-v4m7` — tenant isolation       | Implemented       | `SC-a9c2` returns its own entry; `SC-j6r8` gives the same `null` for a missing and a foreign tenant without nested leakage. |
| `BR-p7y5` — full entry mapping     | Implemented       | `SC-w3n4` and `SC-e8t1` check every field, Global ID types, nullable actor/workflow and the original timestamps.            |
| `BR-x2q9` — full operations        | Implemented       | `SC-g4v6` and `SC-l9b3` check position order, the order of changes and the absence of hidden values in the whole response.  |
| `BR-u6g2` — request-scoped loading | Implemented       | `SC-k8a5` proves batching/dedup within a request, `SC-d3y7` — no cache leakage between requests and projects.               |

The query is ready when all ten scenarios pass, including reading through a Federation reference,
and operations cannot be loaded as a standalone unscoped public result.

## Readiness criteria: `AuditQuery.auditEntries`

| Rule                                 | Static assessment                               | Readiness criterion                                                                                                                                          |
| ------------------------------------ | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `BR-c5h2` — project-scoped set       | Implemented                                     | `SC-n8w7` and `SC-u3f9` check the same tenant scope for edges and count before the other predicates.                                                         |
| `BR-r7k4` — filters                  | Implemented for the main semantics              | `SC-b6m1`, `SC-y2p8`, `SC-d9c5` and `SC-c4m7` check AND/OR, target dedup, exact command match, repeats, empty lists and inclusive bounds.                    |
| `BR-v8c3` — time interval            | Not fully implemented                           | `SC-h2d7`, `SC-p7n4` and `SC-v6t1` check an inverted interval, an invalid DateTime and comparison of the same instant with different offsets.                |
| `BR-f4x8` — filter ID types          | Implemented                                     | `SC-k1v7` and `SC-q6h3` check malformed, namespace, unknown entity and incompatible actor before SQL.                                                        |
| `BR-m9d2` — bounded Relay pagination | Partly implemented via `createRelayQuery`       | `SC-t5r6`, `SC-a4n8`, `SC-v7j1`, `SC-y1h6` and `SC-r8q2` check limits, the args matrix, both directions and semantic cursor binding.                         |
| `BR-g3p6` — consistent connection    | Implemented without an explicit snapshot policy | `SC-x8b4`, `SC-e2y9` check the empty shape and the tie-breaker; the behaviour of edges/count under concurrent ingestion is separately accepted and verified. |
| `BR-q4s7` — single snapshot          | Not implemented explicitly                      | `SC-w9k2` checks the consistency of edges, pageInfo and totalCount under concurrent ingestion.                                                               |

The query is ready when all 19 scenarios pass and the interval and snapshot rules have a stable
GraphQL and database contract.

## Readiness criteria: `AuditQuery.timeline`

| Rule                                      | Static assessment                         | Readiness criterion                                                                                                            |
| ----------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `BR-h6t3` — typed target identity         | Implemented                               | `SC-p4k7` and `SC-c9m2` check the type/id pair and reject malformed/foreign namespace/unknown type before SQL.                 |
| `BR-y7n5` — root and operation targets    | Implemented via the target projection     | `SC-r3d8` and `SC-w8f1` check the root, an owned target, several aggregates and the absence of duplicates of one event.        |
| `BR-b4q9` — project-scoped timeline/count | Implemented                               | `SC-z6v2` and `SC-j5h7` check edges/count and the same empty result for a missing/foreign target.                              |
| `BR-s2x6` — bounded Relay pagination      | Partly implemented via `createRelayQuery` | `SC-m3c8`, `SC-f9r4`, `SC-n4a7` and `SC-g6w9` check both directions, limits, the args matrix, stable order and cursor binding. |
| `BR-e6p4` — single snapshot               | Not implemented explicitly                | `SC-a3r8` checks the consistency of edges, pageInfo and totalCount under concurrent ingestion.                                 |

The query is ready when all eleven scenarios pass, the snapshot contract is implemented, and the
target projection and the entry are created in a single transaction in all verified cases.

## Recommended order of closure

1. Implement tenant ownership, interval validation and a single database snapshot for connections.
2. Align the resolver with the generated types and the single registry.
3. Add ingestion acceptance at the event delivery boundary.
4. Add e2e for namespace/authorization, `auditEntry`, `auditEntries` and `timeline`.
5. Check each new test separately against the e2e rules, and review the results before marking any
   specification `verified`.
