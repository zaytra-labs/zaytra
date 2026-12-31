---
title: A flat, typed Admin GraphQL API
status: accepted
distribution: public
---

# A flat, typed Admin GraphQL API

## Decision

Publish operations directly on `Query` and `Mutation`. Each field has one owner that declares it in
SDL and binds it by name. Separate classes can own fields on the same root. An entity field takes
its identity from a real parent. Services and apps share the field namespace, and an extension uses
a unique app or resource prefix. The system rejects duplicate ownership, missing bindings and domain
wrappers before startup.

Use lower camel case for fields, singular for individual reads and plural for collections. Public
IDs identify a specific type. A resource with several unique keys takes one typed `by` argument.
Alternative inputs require exactly one present, non-null branch, including when a caller supplies
variables. A global ID is a selector. The server verifies the actor and tenant independently. The
root owner enforces its type policy before doing work, including on raw results. Clients can alias
any field. Errors refer to the response key.

Create a resource through `<entity>Create(input:)`, edit it through
`<entity>Update(<entity>Id:, operations:)` and delete it through `<entity>Delete(<entity>Id:)`. A
current-user or project settings command takes its scope from the verified request. Domain errors
retain `code`, `field` and `message`. A dependent batch retains position, identity, application
status and original paths through commit, rollback and recovery.

## Consolidated operations

- `organization(by: { id: ... })` and `organization(by: { name: ... })` share current visibility.
  `Organization.application` and `Organization.applications` check the selected organization and
  application permission again. Identity and tenant checks also apply to entity references.
- `organizationUpdate` owns role changes. The order is fields, ownership, members, then roles. Each
  role uses one create, update or delete branch. Assignment to a new role needs its committed
  identity in a later request. The transaction preserves membership and role policies, identity,
  per-position audit, invalidation and durable results. A role-only request requires the
  corresponding role permission. No earlier position can grant the authority for a later one.
- `fileCreate` accepts one binary upload or one external metadata record. The multipart path is
  `variables.input.upload.file`. External metadata does not start a download. Permanent file
  deletion still requires an explicit `permanent` choice.
- `apps(first: 1, where: { code: { _eq: ... } })` selects a definition regardless of installation. A
  direct installation lookup still selects a specific instance. An extension applies its own
  visibility and scope requirements.
- `auditEntries(where: { targetId: ... })` includes matching aggregates and operation targets once
  per event. The separate activity log includes comments.
- `notificationDefinitions(key:)` selects before resolving `channelSettings` or
  `template(channel:, locale:)`. Unknown keys fail with `NOT_FOUND` after the access check. A
  preview is an uncached read. Drafts never trigger delivery or a workspace refetch.

## Why some actions have independent fields

| Action                                         | Reason                                                                                                           |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `currentUser`, and `authorizationCheck`        | These describe the verified subject. A decision is advisory and each subsequent operation must authorize itself. |
| `profileAvatarUpload`                          | A user's avatar belongs to the user even without a selected project.                                             |
| `organizationLogoUpload`                       | A logo belongs to the organization even without a selected project.                                              |
| `fileUploadFromUrl` and `fileUploadFromUrlJob` | Import accepts a durable batch and exposes polling. Retries reuse a project-scoped request key.                  |
| `appInstallationCheckReadiness`                | A live probe requires configure access and contacts the app. A passive read cannot start a probe.                |
| `auditCommentCreate`                           | A comment is an independently authored, immutable item in a mixed activity log.                                  |
| `notificationSendTest`                         | Sending has an external effect and requires write access. A preview is a read.                                   |
| SMTP configuration commands                    | The installed app owns the resource, supplies presets and verifies the installation on every read and write.     |

Admin uses platform OAuth and the account API for login, refresh, logout, device management and
credentials. Headless application sign-in uses a separate issuer from the platform. Retain
application client management and the issuer, token, userinfo and JWKS URLs. Applications own the
sign-in UI and consent. Use headless logout to end a session. Request a client secret only at
issuance. Keep it out of snapshots, logs and cache.

## Removed Admin capabilities

The Workflow Control page and its operations have been removed together. The remaining removed
operations had no Admin or E2E consumers. Internal storage, delivery, broker, event and worker
contracts retain their own lifecycle.

| Removed field                          | Consequence and retained behavior                                                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `mediaSettings`                        | No project storage settings page through GraphQL. Environment and project storage configuration remain operational dependencies.     |
| `cdnDeliveryPreview`                   | No independent delivery simulation. The file still resolves its delivery URL with routing, transforms and fallback.                  |
| `cdnAdapterCapabilities`               | No adapter inventory query. Runtime delivery still uses the configured adapters.                                                     |
| `bucketCreate`                         | No interactive registration of buckets. A new project must be able to upload using provisioned storage.                              |
| `cdnConfigurationCreate`               | No creation of a delivery configuration through Admin.                                                                               |
| `cdnConfigurationUpdate`               | No editing of routing rules or CDN settings through Admin.                                                                           |
| `cdnConfigurationDelete`               | No removal of a delivery configuration through Admin.                                                                                |
| `cdnConfigurationTest`                 | No draft delivery test through Admin.                                                                                                |
| `fileUploadPrivateEvidence`            | No Admin upload of private evidence. Private storage remains private. Ordinary library uploads cannot substitute for this operation. |
| `applicationAuthProviderValidate`      | No independent provider diagnostic. Writes still validate provider configuration. Social sign-in remains available.                  |
| `appLifecycleOperation`                | No lookup by operation ID alone. Select installation history with its installation ID.                                               |
| `auditEntry`                           | No deep link by event ID alone. Use filtered history or entity activity.                                                             |
| Workflow Control queries and mutations | Admin no longer lists DBOS applications, workflows or executors. DBOS recovers on restart.                           |

## Connections and release

Use one positive explicit page size. Root and nested connections share the argument order and cursor
rules in the Admin resolver contract. Start a new traversal after a scope, filter, order or
projection change. Cache pages only within the right workspace, parent and arguments.

The source repository maintains the complete mapping and ownership inventory in
`scripts/admin-graphql-contract.json`. The 75 original application paths become 20 queries and 24
mutations. Both surviving top-level fields count once. Federation internals are excluded. The
contract check compares field names, arguments, owners, connection shapes and executable documents,
including fragments.

Before rollout, review operation traffic for consumers outside the repository. Verify a fresh
database and project, the platform and application sign-in flows, file upload and delivery, and
every packaged client against a single composed schema. Apply the Media visibility migration. Drain
old role workflows before replacing their workers. Coordinate the six subgraphs, gateway, SMTP app
and Admin assets in one release. Evict old bundles, persisted documents and cursors. Rollback
restores the previous compatible set together. Do not mix schemas or add aliases.
