# Docker Swarm deployment implementation plan

> Historical plan: the Kubernetes/Helm settings and the related release/preview workflows have been
> removed. References to their implementation below describe the state as of the plan's date. The
> shared application configuration now lives in `deploy/runtime/config.yaml`.

Date: 2026-09-19. Status: revised implementation plan. The document describes the target
implementation; infrastructure, runtime and CI are not changed by this document. The acceptance
checks below have not been performed yet.

## 1. Goal and scope

Add a `swarm` deployment backend for `stage` and `production` while keeping the standalone `k8s`
backend on Cloudfleet CFKE. The backend is selected explicitly in deployment and CI. Business
services do not detect the orchestrator and contain no Kubernetes/Swarm conditional branches.

Both backends use the shared runtime image from GHCR, Bootstrap, Hive Gateway, DBOS, Infisical,
external PostgreSQL and S3, Cloudflare Tunnel and Terraform Cloud. A single built digest passes
stage and is then promoted to production of the chosen backend. The documentation stays on
DigitalOcean App Platform; the Admin frontend is not part of this work.

A release includes a downtime window: close ingress, stop all executors, run migrations, start,
check readiness and open ingress. There is no automatic image rollback after migrations have
started. No data migration, backfill or compatibility layer with the legacy deployment is created.

The first delivery includes Terraform, bootstrap, the renderer, secret delivery, a resumable
release, retention of the required DBOS executor generations, CI, observability and recovery. Swarm
PR previews, autoscaling, automatic cutover between backends, zero-downtime migrations and multiple
replicas of one gateway are excluded. Kubernetes preview is kept.

## 2. Source contracts and required changes

Before implementation, use the following documents and sources:

- [Deployment profiles](../specs/docs/configuration/deployment-profiles.md).
- [Bootstrap and DBOS](../specs/docs/configuration/bootstrap-config.md).
- [Execution roles](../specs/docs/architecture/runtime-execution-roles.md).
- [Routing](../specs/docs/configuration/service-runtime-routing.md).
- [Lifecycle](../specs/canonical/shared/runtime-process-lifecycle.md).
- [Horizontal scaling](../specs/canonical/shared/runtime-horizontal-scaling.md).
- [Runtime image](../deploy/images/runtime.Dockerfile), the removed Helm runtime, the removed
  Kubernetes migration Job.
- [Migration runner](../packages/cli/src/scripts/migrate.ts),
  [Workflow Control](../services/workflow-control/src/workflow-control.nest-service.ts).

The current code requires changes before the first working Swarm release:

| Area             | Observed state                                                                                    | Required work                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Migration config | The loader uses `join(rootDir, configFile)` and returns an empty object when the file is absent   | Support an absolute path; rule out silent substitution of the deployment config            |
| Retained API     | The retained flag disables the scheduler; Workflow Control starts Conductor based on the API role | Separate registration of direct workflows from starting inbound API/control plane          |
| DBOS schema      | Bootstrap runs `dbos schema` before starting executors                                            | In deployment, move schema changes into the migration phase; only verify at startup        |
| IAM              | The environment root key provider is forbidden when `NODE_ENV=production`                         | Wire in a platform `ApplicationAuthRootKeyProvider` and confirm that the image works       |
| Shared image     | Federation composition reads configuration from the Helm directory                                | Extract a shared base and keep addressing that works for both backends                     |
| Secrets          | The admission secret also signs durable input                                                     | Forbid routine rotation of this secret while there is work that requires the old signature |

These are implementation tasks, not optional investigations. A missing solution for any of the first
four items blocks acceptance of a full stage release. Infrastructure can be prepared separately.

Before changing code, write the new observable runtime contracts into the corresponding canonical
specs per [specs/AGENTS.md](../specs/AGENTS.md): English requirements, stable BR/SC IDs, a scenario
for each rule. This plan does not replace the normative specifications.

## 3. Target environments and decisions before provisioning

Required parameters: `backend: k8s | swarm`, `profile: stage | production` and a deployment ID. Do
not infer the backend from the presence of a kubeconfig, Docker context or directory.

Each target has its own cluster ID, stack/namespace, Terraform workspace, Infisical credentials and
environment/path, application DB, DBOS DB, buckets, tunnel and public hostnames. A k8s-stage and a
swarm-stage running at the same time do not share databases and do not manage the same DNS record.
The documentation keeps a single DNS/state owner. Moving a public hostname between backends is a
separate cutover.

The runtime environment remains `stage` or `production`; resource names include the backend, for
example `swarm-stage`. Preview remains Kubernetes-specific.

Before machines are created, the person responsible for the deployment fills in a versioned
environment inventory:

| Decision            | What is recorded                                                                      | What is blocked without it |
| ------------------- | ------------------------------------------------------------------------------------- | -------------------------- |
| Platform            | Exact OS and Docker Engine/CLI versions, CPU architecture, image platform             | Provisioning               |
| Production topology | Three managers, placement across failure domains, workers or co-located roles         | Production provisioning    |
| Management          | Control host, SSH/VPN route, host keys, administrators, fencing via the cloud API     | Bootstrap and release      |
| Storage             | Identifiers of both DBs, buckets, Infisical paths, Terraform workspaces               | Bootstrap and release      |
| Operations          | Numeric downtime budget, RPO/RTO, backup retention, owners                            | Production promotion       |
| Resources           | Reservations/limits, headroom for node loss, DB connection budget including retention | Production promotion       |
| Registry            | Source of pull credentials and the procedure for renewing them before expiry          | Release                    |
| Observability       | Placement of collectors, sinks, retention, storage and external probes                | Stage acceptance           |

The plan does not fill in unverified versions and machine sizes. These values are mandatory inputs;
empty values do not get implicit production defaults.

## 4. Implementation structure

```text
deploy/
  config/runtime.yaml
  scripts/prepare-runtime-config.mjs
  images/runtime.Dockerfile
  images/runtime-entrypoint.mjs
  terraform/                          # shared Cloudflare and DigitalOcean Docs
  k8s/                                # existing Kubernetes backend
    scripts/release.sh
  swarm/
    README.md
    RUNBOOK.md
    zaytra.stack.yml
    values/{stage,production}.yaml.example
    schema/deployment.schema.json
    schema/release-manifest.schema.json
    schema/compatibility.schema.json
    scripts/bootstrap-cluster.sh
    scripts/render.mjs
    scripts/sync-secrets.mjs
    scripts/release.sh
    scripts/release-state.mjs
    scripts/verify.mjs
    scripts/gc.mjs
    observability/
    terraform/
      modules/swarm-hcloud/
      environments/stage/
      environments/production/
.github/workflows/deploy-swarm.yml
```

New file names may be refined during implementation; module responsibilities stay the same. Changes
to the shared migration runner, runtime lifecycle, Helm and canonical specs are part of the same
project.

## 5. Shared configuration and image

Move the base from `deploy/k8s/helm/zaytra/files/config.yaml` to `deploy/config/runtime.yaml` and
update all consumers at once. Chart preparation deterministically copies the base into `files/`
before render/package; a drift check is mandatory. Helm does not read a file outside the chart.

The image performs federation composition from the shared base. Subgraph URLs use stable aliases
that both backends provide. The Swarm renderer creates aliases for all API services and the broker,
including hosted Apps. If the current composition does not allow this, the shared addressing
mechanism is changed before image acceptance; a separate rebuild for production or Swarm is
forbidden.

Swarm mounts a versioned Docker Config at `/run/configs/zaytra.yaml`; the YAML contains
placeholders, not secret values. `CONFIG_FILE` is an absolute path. The migration loader and the
runtime resolve absolute paths the same way, and relative paths from the documented project root.

The deployment configuration requires:

- an error on a missing/unreadable file, an invalid schema and unresolved placeholders;
- explicit connections to the application and DBOS databases, without localhost defaults and without
  reading a local `.env`;
- a single env/config conflict policy; different ways of starting do not pick different databases;
- verification of the expected database identities before the first schema change;
- correct handling of URL credentials without leaking them into logs.

Introduce an explicit deployment mode for schema preparation: the migration runner performs all
required steps, the runtime only verifies readiness. Account for application migrations,
`workflow_control`, the DBOS system schema and the creation of `dbos.transaction_completion` in the
business DB. The exact order is fixed in the migration plan based on dependencies; hidden DDL after
the `migrated` phase is not allowed. Local/e2e keep an explicitly documented preparation method;
deployment does not use an automatic fallback.

Apply the same changes to the Kubernetes Job and runtime. Old images that do not support the new
startup contract are not included in the first retained set. The first Swarm release starts in an
empty environment, which allows the contract to be introduced without legacy adapters.

## 6. Infrastructure and network

The `swarm-hcloud` Terraform module creates the private network/subnet, servers, placement policy
and firewall. It has its own provider lock files and independent environment roots. Cloud-init
installs the OS, a pinned Docker and the host firewall. Join tokens, unlock keys and
Infisical/registry credentials are not passed into Terraform user_data or state. Swarm membership is
handled by a separate bootstrap.

Stage: one manager, no HA. Production: three managers; dedicated workers or co-located roles are
determined by the resource budget. For co-located nodes, reserve CPU/RAM for the control plane.
Three managers keep quorum when one is lost; continuity of single API/gateway instances is not
promised.

Bootstrap checks membership/cluster ID, configures the private `advertise-addr` and
`data-path-addr`, node labels and production autolock. The unlock key is stored separately from
backups; the unlock procedure after a restart is part of the runbook. Foreign membership is an
error, not a reason for an automatic rejoin.

Between nodes, private 2377/tcp to managers, 7946/tcp+udp and 4789/udp are allowed. SSH is reachable
only through the chosen administrative route. The Docker API/socket and application ports are not
published externally. Account for the actual effect of the cloud firewall on private traffic and
Docker's rules in the host firewall. For an encrypted overlay, fix ESP, MTU and the network budget
before enabling it.

Each stack gets separate external overlay networks created before migration:

- edge: cloudflared, gateway and the IAM endpoint of the current API runtime;
- runtime: API, workers, gateway, retained executors and the temporary migration service.

Cloudflared is not connected to the runtime network. IAM inside the monolith means that edge
connectivity by itself does not filter the monolith's other ports; this is accounted for in the
trust model. The overlay does not replace NetworkPolicy and application-level authorization.

Allow the required outbound connections to GHCR, Infisical, Cloudflare, PostgreSQL, S3, DNS/NTP and
the integrations in use. Do not enable unverified egress restrictions in production.

## 7. Runtime topology and retained executors

| Process            |            v1 replicas | Purpose                                                        |
| ------------------ | ---------------------: | -------------------------------------------------------------- |
| monolith           |                      1 | Current API, scheduler and the single current Workflow Control |
| aggregate-workers  |                      2 | Full current set of mutation groups                            |
| background-workers |                      1 | Remaining assigned background groups                           |
| gateway-admin      |                      1 | Admin GraphQL and subscriptions                                |
| cloudflared        | stage 1 / production 2 | Public ingress                                                 |
| retained           |           Per manifest | Unfinished generations of API and workers                      |

### 7.1. Retained mode contract

Keep `ZAYTRA_RETAINED_EXECUTOR=true`, but extend its implementation:

1. The original runtime name, DBOS application name, execution version, service/group assignments
   and registration of direct API workflows are preserved. The API role must not simply be replaced
   with a worker role.
2. The scheduler, inbound broker/GraphQL/business HTTP listeners, the Conductor server and the
   operator API are disabled. Operational health/metrics remain. The listener ban is enforced in
   code, not only via DNS.
3. Outbound broker calls and authorization are preserved; the current API aliases are used.
4. The DBOS executor connects to the current Conductor. The current control plane knows the union of
   application names of the active and all retained generations, including those removed from the
   current topology.
5. Retained readiness means registration of the required executors, a connection to the current
   Conductor and availability of dependencies, not just a working HTTP health endpoint.

Implement this mode first in the shared image and in both deployment backends. Keeping old
assignments does not mean granting the old process the right to accept new external commands.

The manifest stores all required generations, for example A and B during the transition A → B → C.
For each: digest, application/runtime, execution version, assignments, replicas, config revision and
secret bindings. Retained services do not get API aliases. `ZAYTRA_INSTANCE` reflects the Swarm
task; the DBOS executor UUID assigned when connecting to Conductor remains a separate identity.

### 7.2. Generation compatibility

The renderer does not prove semantic compatibility of schemas and workflows. For a candidate, create
a compatibility artifact whose checksum is included in the manifest:

- the candidate digest and the exact set of retained digests/application versions;
- target identifiers and checksums of the migrations of both databases;
- a decision for each pair: `retain` or `requires-drain`;
- compatibility of data, durable input, replay, calls to current APIs, child workflows, DBOS
  SDK/system schema and the secrets in use;
- links to the results of acceptance scenarios and a review record by the owner of the affected
  runtime.

If there is no artifact, coverage is incomplete or its inputs have changed, the release is blocked
before shutdown. A single boolean `compatible=true` is not considered proof. Any unconfirmed
combination gets `requires-drain`; compatibility is not achieved through backfill or a legacy API
fallback.

For `requires-drain`, close admission of new work for the old generation, including the scheduler
and internal producers, while leaving the required executors and dependencies running. Wait for the
work to finish, then stop the runtime and re-check that there is no recoverable state. If admission
cannot be closed selectively, use a separate maintenance window. A timeout does not permit deleting
or rewriting workflows: the release stays blocked. New work discovered after shutdown means
returning to the explicit drain procedure before any migrations.

Retention cleanup runs under the shared deployment lock. The check covers pending/running,
queued/delayed and other recoverable states of the pinned SDK, child work and supported operator
recovery. If a terminal workflow may be restarted, either its executor is retained or the ability to
restart it is explicitly closed before deletion. Zero CPU, age and an empty queue are not
sufficient. Deletions are computed from the manifest; an unconditional `stack deploy --prune` is
forbidden.

## 8. Secret files and rotation

Create an entrypoint that, in an explicitly enabled Swarm file mode, reads an allowlist
`ENV_KEY → /run/secrets/ENV_KEY` for the specific process. Files are data: no `eval`, `source` or
shell interpolation. Preserve exact multi-line values and trailing newlines; reject NUL. Unknown
keys, a missing required file and an env/file conflict make startup fail.

The entrypoint starts the target process with correct propagation of signals and the exit code. For
a Node wrapper, explicitly implement signal forwarding and waiting for the child process; do not
treat the presence of a wrapper as equivalent to shell `exec`. Mount UID/GID/mode allow the `node`
user to read without root. Kubernetes uses env mode; check commands that bypass the image
ENTRYPOINT.

Infisical sync fetches only allowed keys from a dedicated environment/path. The runtime, gateway,
migration and tunnel sets are separated according to actual needs. Docker Secrets are created via
stdin/API, without values in argv, YAML, Terraform, CI outputs or logs. Temporary data lives only in
a restricted directory with guaranteed cleanup. A Docker Config never contains a secret payload.

Secrets are immutable; names include the environment, an opaque revision and the key. Reusing a
revision with different content is an error. A snapshot of Infisical versions is recorded before
objects are created; a partially fetched snapshot is not published as ready. Do not use the hash of
a weak secret in a public name. The payload does not go into the release journal or the
compatibility artifact.

### 8.1. Policy by secret class

| Class                          | v1 rule                                                                                                                                            |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Admission signing secret       | Stable while accepted workflows or permitted replay require old signatures. Routine rotation is blocked even if the execution version is unchanged |
| Conductor/operator credentials | If independent rotation is needed, use the existing explicit overrides; update the current control plane and all clients in a coordinated way      |
| Broker tokens                  | Update active and retained callers and the receiving APIs in a coordinated way within a closed window                                              |
| DB/S3/provider credentials     | New credentials must work with all required images; switch all consumers and verify before revoking the old ones                                   |
| IAM encryption/signing keys    | Keep the versions needed to decrypt data and verify valid signatures, per the IAM contract; do not tie their lifetime to the number of containers  |
| Tunnel token                   | cloudflared only; rotate separately from the app migration unless combining them is explicitly required                                            |

Synchronously replacing the admission secret in all containers does not make old durable signatures
valid. V1 does not introduce a signature keyring for workflows and does not re-sign stored
arguments. Admission rotation is allowed only after it has been proven that there is no work or
re-run that depends on the old key. A key compromise requires a separate incident decision with
admission stopped; this plan does not promise safe automatic rotation in that case.

Retained config consists of immutable execution assignments and explicitly managed operational
bindings: current endpoints and compatible credentials. Any change of bindings gets a new
config/manifest revision. Blindly keeping all old secrets forever is forbidden.

GC checks references in active/retained services, unfinished attempts and the permitted recovery
set; before deletion it re-checks live Docker references under the lock.

## 9. Renderer, gateway and edge

The renderer is a deterministic offline function of validated inputs and the manifest. It does not
receive secret values. Output: the stack, configs, the manifest, compatibility references and a
redacted diff. A separate online preflight checks the target, live specs, quorum, credentials,
capacity, databases and images.

The manifest contains the schema version, release ID, backend/profile/cluster/stack,
digest/commit/version, execution versions, assignments, replicas, resource limits, config IDs,
secret references, retained sets and artifact checksums. All images, including cloudflared, are
pinned by full digest. The release ID is safe for Docker names and is not taken directly from an
arbitrary version string.

Validate single API ownership, completeness of worker groups, the Conductor application registry,
identical compatible secrets, absence of Kubernetes FQDN/localhost in Swarm routes and the total DB
pools. The image's IAM capability is confirmed by build metadata and the result of a check of the
production configuration; an arbitrary deployment flag is not sufficient.

Use the subset of Compose supported by `docker stack deploy`. Warnings about ignored fields are a
validation error. Do not rely on `depends_on`, reading the Compose `.env` or building the image at
deploy time. Update order is `stop-first`, failure action is `pause`.

For each process, set resources, log rotation, a healthcheck with a startup period, and a stop grace
period of at least the runtime drain timeout plus 15 seconds. Readiness is checked separately for
each task from an in-cluster verifier, not through a single service VIP. Before readiness the
application does not accept business requests. After the task set changes, the check is repeated for
the new task IDs.

Parameterize the shared Cloudflare Terraform module with mandatory `admin_origin` and `auth_origin`.
Kubernetes callers pass their FQDNs, Swarm passes the gateway aliases and the IAM alias. Update the
preview callers and check `deploy/k8s/ci/preview-edge.mjs`. Keep the exact public GraphQL and
OAuth/metadata paths and the final 404; subgraphs, callbacks, IAM GraphQL, metrics and the
Conductor/operator API are not published.

Each gateway has one replica. `ZAYTRA_GATEWAY_CALLBACK_HOST` points to the DNS name of that specific
gateway; the callback port/path are kept. The renderer forbids replicas >1 and updates with two
tasks serving at the same time. After a restart the client reconnects; callback delivery and
reconnect are verified for Admin.

Replace `TUNNEL_POD_CIDR` with a shared `TRUSTED_PROXY_CIDRS` in all consumers in one change,
without a fallback. Align the type with the IAM schema. Trust the minimal range of the actual
cloudflared → IAM hop; determine it by observation on stage. The direct request check must rule out
context spoofing via forwarded headers.

## 10. Release management and the durable journal

### 10.1. Single writer

CI and the operator run mutations through one dedicated control host. The SSH command invokes a
local release process that holds a `flock` on cluster/stack for its whole lifecycle. CI concurrency
uses the same target and `cancel-in-progress: false`. Losing the CI connection does not release the
lock of a running release process. Direct writes from other managers are forbidden by the access
procedure; emergency actions are recorded and require reconciliation before the next release.

Failover of the control host is allowed only after confirmed fencing of the previous writer.
Temporary unavailability of the host does not prove that it has stopped. Docker manager access is
not described as namespace-scoped RBAC: isolation is provided by separate clusters and
administrative access.

Store the journal on a persistent disk of the control host at
`/var/lib/zaytra-deploy/<deployment-id>/`. Writing an intent/result is atomic with fsync of the file
and the directory; a backup is sent to protected external storage. The backup may lag: restoring the
journal always requires reconciling with Docker and the databases. Secret payloads are not written
to the journal.

Keep the candidate, the active attempt and the last successful manifest separate. A phase does not
replace facts about operations. Drift is checked against the expected state of the current phase:
scale-to-zero during shutdown is not considered foreign drift. Unexplained changes and a non-empty
stack without a manifest block the release rather than being interpreted as a first run.

### 10.2. Protocol for each action

Before a mutation, write a durable intent: release ID, operation ID, target, expected-before and
desired-after checksums. Objects get deterministic names and labels from these identifiers. After
the action, read the actual state, then write the observed result. A re-run first finds the
operation by identity and reconciles the spec; a mismatch forbids re-creation.

| Interrupted step                                | Action on resume                                                                                                                       |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Config/secret created, result not written       | Find the object by operation identity; reconcile the non-secret spec and the recorded snapshot provenance; do not use it if uncertain  |
| Scale/stop performed, result not written        | Reconcile the service spec and the actual tasks/nodes; replicas=0 is not sufficient                                                    |
| Migration service created, ID not written       | Find it by unique operation name/labels, write the ID and all attempts; do not create a second run                                     |
| Migration finished, result not written          | Reconcile the task outcome, the migration receipt and the histories of both databases; an exit code alone does not replace the receipt |
| Stack partially applied                         | Match each service against the desired spec; finish only the missing actions with ingress closed                                       |
| Ingress opened, successful manifest not written | Close ingress, reconcile the candidate and repeat readiness/publication; do not re-run migrations                                      |
| Old copy of the journal restored                | Reconcile operation labels, DB receipts and actual task sets; an unknown outcome requires investigation                                |

Manual investigation is acceptable when the outcome is uncertain; blindly repeating a migration that
may already have run is not acceptable. Resume uses the same release ID and immutable artifacts.
Changing the digest, config, assignments or bindings creates a new candidate with an explicit
reference to the failed attempt.

## 11. Release phases and migrations

| Phase      | Action and completion condition                                                                                         |
| ---------- | ----------------------------------------------------------------------------------------------------------------------- |
| locked     | Take the lock, check cluster/stack, the journal and phase drift                                                         |
| validated  | Check artifacts, IAM, compatibility, credentials, resources and databases; if needed, perform a separate requires-drain |
| prepared   | Create networks/configs/secrets, check image availability on eligible nodes                                             |
| stopping   | Scale cloudflared to zero and confirm it stopped; stop the gateway and the entire active/retained runtime with drain    |
| stopped    | Confirm there are no live executors, re-check retention/drain; fenced nodes cannot come back with their old tasks       |
| migrating  | Run the serialized migration plan; each step has a verifiable outcome                                                   |
| migrated   | A durable receipt and histories confirm the target schema of both databases                                             |
| deploying  | Apply the candidate and the retained set with cloudflared replicas=0                                                    |
| verifying  | Check each task, the current Conductor, retained registrations, routing and the gateway                                 |
| publishing | Write the open intent, open cloudflared, check the public endpoints                                                     |
| succeeded  | Atomically record the successful manifest and the check results                                                         |
| failed     | Record the original phase, the actions performed, the safe state and diagnostics                                        |

If a node is unreachable by the managers, the old process may still be alive. Before migration,
confirm power-off/fencing via the provider, or restore connectivity and confirm that the tasks have
finished. Fencing stays in effect until a controlled return of the node; it must not be turned back
on immediately with the old task. This applies to cloudflared, all executors and the previous
migration task.

### 11.1. Migration runner

The temporary service uses the candidate digest, `/app`, the file-secrets entrypoint, an absolute
`CONFIG_FILE`, restricted DB credentials, the runtime network and registry auth. One replica,
`restart-condition none`, an initial deadline of 900 seconds. These parameters do not guarantee
exactly-once on node loss or a replacement task.

In the shared migration runner, implement a deployment-wide PostgreSQL advisory lock on a dedicated
connection to the DBOS DB before the first DDL in any database. All deployment migration entrypoints
of both backends use this protocol. The lock key is bound to the database/deployment identity; the
results of libraries' per-service locks do not replace it. If the lock session is lost, the runner
stops; an unknown outcome requires stopping/fencing the whole task before any next run. Losing the
connection must not be taken as proof that SQL already sent to the other database has completed.

The receipt in the DBOS DB stores the release/operation ID, digest, migration-plan checksum, the
identities of both databases, the initial state, completed steps and the outcome. Bootstrapping the
service ledger and the lock protocol is idempotent and runs under the same lock. Success is recorded
after all steps have been verified. There is no single transaction across the two databases: partial
execution remains an explicit state.

Each step is either atomic within its database together with the migration history record, or has a
separate verifiable postcondition and a recovery procedure. Migrations must not be declared
repeatable by default. A replacement task without a permitted resume does not run DDL, even if it
managed to obtain the lock.

Failed/Rejected/timeout/node loss stop automatic progression. Cancel the desired execution, confirm
shutdown or fencing; keep redacted logs, task outcomes and the receipt for diagnostics. Expiry of
the deadline by itself neither stops the process nor permits a new release.

### 11.2. Startup errors

Before the first DDL, restoring the previous deployment is possible as a separate operation after
confirming that migrations have not started. After DDL has started, the old image is not started
automatically.

On a readiness/publication error, close ingress and stop the entire running active/retained set, not
only the candidate. Verify the actual shutdown; apply fencing for unreachable nodes. A fix is
released as a new candidate against the actual schema.

Closed ingress does not mean there are no side effects: after workers/recovery and the scheduler
start, they may already change the databases and call providers. The journal records the start of
execution; a failed release is not considered transactionally rolled back. A DB restore does not
undo external effects.

## 12. CI, observability and operations

Keep the shared `build-services.yml` build; orchestration takes a mandatory backend. Kubernetes
deploy remains a separate path; Swarm calls the control host. GitHub Environments: `k8s-stage`,
`k8s-production`, `swarm-stage`, `swarm-production`; the profile is passed separately, including to
the E2E job. Production accepts only a digest that has successfully passed stage of the same
backend.

Keep the existing stage → E2E → production gate. Restrictions on the agent's commands in the current
work are not a reason to remove the permanent CI gate. PRs/previews do not get production
SSH/Infisical credentials. Check the source SHA of the main branch, the image platform and the
target identity.

Pass GHCR auth through a temporary Docker config and the service/stack registry auth mechanisms. Use
a credential with a managed lifetime; do not treat a short-lived build token as a guarantee for a
late reschedule. The runbook describes updating auth on all services before expiry and verifying a
pull on a node without an image cache. Runner credentials are cleaned up after the operation.

Swarm observability uses its own collectors/discovery, not the Kubernetes PodMonitor. Collect
per-task runtime/gateway metrics, node/container metrics and logs with a bounded local size. Docker
discovery gets only the necessary read access through a restricted proxy or file discovery; an
unrestricted socket is not mounted into the collector. The external probe runs outside Swarm.

Alerts: quorum/node loss, replicas mismatch, restart loop, release stuck, migration failure,
Conductor/recovery failure, DBOS backlog, tunnel down, disk pressure, pull credential expiry. Labels
include backend/profile/stack/runtime/release with bounded cardinality.

Backup covers the Swarm control plane, the journal, the external databases, and the S3 recovery
policy separately. A Swarm backup is taken with Docker stopped on the chosen manager; production
keeps quorum, while single-node stage requires a separate window. Secrets in the Swarm backup
require the backup to be protected.

A Swarm restore does not allow the saved service specs to start automatically: the backup may
contain old images while the DB schema is newer. First isolate the restored cluster from the
application databases, public ingress and providers, reconcile the journal/receipts/live schema, set
a safe desired state, and only then allow execution. Restoring the external databases uses a
coordinated procedure for business and DBOS state and a separate review of external effects.

The runbook covers first release, resume, rotation, retention cleanup, scale, drain, node
replacement, quorum loss, unlock, writer failover, backup/restore and fixing a partial migration.

## 13. Implementation order

| Stage                   | Work                                                                                                                                     | Exit criterion                                                                  |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 0. Contracts            | Fill in the inventory; pin runtime/spec changes, migration receipt, compatibility schema, IAM provider and secret policy                 | No unknown mechanism on which a safe startup depends                            |
| 1. Shared runtime       | Fix the config loader; implement retained lifecycle, schema preparation, secret entrypoint and IAM provider; update Kubernetes consumers | The image supports both backends and is fit to be the first retained generation |
| 2. Stage infrastructure | Terraform, control host/journal, bootstrap, network and fencing                                                                          | An empty stage is reproducible; writer and target identity are verifiable       |
| 3. Deployment artifacts | Renderer, schemas, immutable configs/secrets, topology, aliases and closed ingress                                                       | A full candidate is validated before the runtime is stopped                     |
| 4. Release engine       | Intent/result protocol, reconciliation, migration serialization, retention and failure handling                                          | First and repeated stage releases resume according to the described protocol    |
| 5. Stage acceptance     | Fault injection, rotation, recovery, callbacks, observability and Kubernetes regression                                                  | The matrix below passes with preserved evidence                                 |
| 6. Production           | Three managers, capacity, RPO/RTO, restore rehearsal, CI promotion and handover                                                          | The accepted stage digest is running and confirmed in production                |

Stage 2 can proceed after the infrastructure decisions of stage 0, in calendar parallel with stage

1. A working release engine requires stages 1–3 to be complete. Production provisioning does not
   replace stage acceptance. Before stage 6, define the numeric operational budgets and confirm
   recovery.

## 14. Acceptance matrix

The identifiers are local to the plan; canonical scenarios get their own SC IDs per the specs rules.

| ID  | Check                                                                 | Expected result                                                                                  |
| --- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| P01 | Foreign cluster/profile, unknown drift, missing digest/IAM evidence   | Rejected before any runtime change; the foreign target is not modified                           |
| P02 | Absolute and relative CONFIG_FILE, missing file/placeholder           | Correct configuration or an explicit rejection before connection/DDL, no localhost fallback      |
| P03 | First release                                                         | Networks/configs/secrets and the migration ledger are ready before migration starts              |
| P04 | Regular release                                                       | All previous executors are stopped before DDL; the runtime does not change the schema at startup |
| P05 | Loss of a node with an old task                                       | Migration is blocked until fencing; the node's return does not start the old task                |
| P06 | Two writers, SSH loss and control host failover                       | At most one writer; no second writer without fencing                                             |
| P07 | Interruption between the mutation and writing the result of each step | Resume finds the action by identity and does not blindly duplicate it                            |
| P08 | Migration task created without the ID being written                   | The existing service/attempt is found; a second migration is not created                         |
| P09 | Replacement task and loss of the advisory lock session                | A second DDL does not start automatically; an unknown outcome blocks continuation                |
| P10 | Partial migration, error and deadline                                 | Runtime/ingress are off, the task is stopped/fenced, receipts and histories are available        |
| P11 | Migration finished before the journal was written                     | Resume checks the receipt and both histories and does not repeat completed work                  |
| P12 | A → B → C with unfinished direct and background workflows             | A and B are retained; a single current control plane serves all applications                     |
| P13 | Retained API and a runtime removed from the current topology          | No inbound business API/scheduler/Conductor; direct workflows are recovered                      |
| P14 | Incomplete compatibility artifact or incompatible schema/API/SDK      | Preflight blocks the release; requires-drain completes before DDL                                |
| P15 | Cleanup with queued/delayed/recoverable state or permitted replay     | Deletion is forbidden; no still-needed version is lost                                           |
| P16 | PEM/JSON/trailing newline, NUL, env/file conflict, non-root           | Values are preserved exactly or explicitly rejected; payload is absent from artifacts            |
| P17 | Admission secret rotation while a durable signature exists            | Rejected; a synchronous restart does not bypass the check                                        |
| P18 | Rotation of DB/broker/Conductor credentials with retained generations | All consumers use coordinated bindings before the old credentials are revoked                    |
| P19 | SIGTERM and drain overrun                                             | The signal reaches the process; tasks are preserved for recovery, shutdown is confirmed          |
| P20 | Runtime reschedule                                                    | Conductor recovers the work with a new executor UUID                                             |
| P21 | Admin subscription and gateway restart                                | The callback reaches its owner; reconnect creates a working subscription                         |
| P22 | Gateway replicas >1 or an overlapping update                          | The renderer rejects the configuration                                                           |
| P23 | Forbidden public paths and spoofed forwarded headers                  | Internal endpoints are closed; the trusted context cannot be spoofed                             |
| P24 | Readiness/publication failure after migration                         | Ingress is closed, the entire active/retained set is stopped, there is no image rollback         |
| P25 | Ingress opened, successful journal entry not yet written              | Resume closes ingress and repeats the checks without repeating DDL                               |
| P26 | Loss of one production manager                                        | Quorum is preserved; service recovery fits within the defined budget                             |
| P27 | GHCR pull on a new node and pull credential update                    | The same digest is available without the old cache and the expired build token                   |
| P28 | Shared changes in Kubernetes and preview                              | Helm preparation, env delivery, migration, retained lifecycle and origins work                   |
| P29 | Restore of an old Swarm backup with a newer DB schema                 | Old tasks do not get access to data before reconciliation                                        |
| P30 | Journal restore and coordinated recovery of external storage          | Numeric RPO/RTO are met; no blind repeat of migrations                                           |
| P31 | GC during an unfinished release and retention                         | Objects in use and foreign stacks are not deleted                                                |
| P32 | Promotion                                                             | The production digest matches the accepted stage digest of the same backend                      |

During implementation, add meaningful checks for config resolution, retained lifecycle,
compatibility validation, secret policy and reconciliation to the diff. Run development commands via
`yarn zaytra`. Follow the project rules: do not run tsc, start, a dev server or a browser for
verification; run tests only when the diff contains new tests, build when a new version of the code
is needed. Run test-bed failure checks on isolated infrastructure as part of the corresponding
implementation task. This document does not claim that these checks have already been performed.

## 15. Completion conditions

The work is complete after acceptance of a full stage cycle, fixing the failures found and promotion
of the same digest to production. The following must be confirmed: release serialization/resume,
shutdown before migrations, no hidden DDL at startup, recovery of retained workflows, correct secret
rotation, callback routing, observability and restore. Kubernetes and preview keep their working
contract. Terraform and stack files without these results do not mean the project is complete.
