# Manual preparation of external services for deployment

This document describes the resources, accounts, projects, API credentials and network permissions
that the operator must create before applying the artifacts from `deploy/framework`.

Target setup: the operator prepares the servers and the Docker Swarm cluster, and the framework
generates Swarm artifacts for that cluster. The external deployment system runs Docker and manages
secrets, migrations and readiness checks. Provisioning servers with cloud providers (Terraform,
cloud-init, Swarm bootstrap) is not part of the first release and is developed in the `extensions`
branch.

## Access summary

| System             | What to create in advance                              | What the external deployment system receives |
| ------------------ | ------------------------------------------------------ | -------------------------------------------- |
| Docker Swarm       | servers, private network, cluster and node labels      | Docker CLI connected to a manager            |
| Cloudflare         | account, active DNS zone, Tunnel and public hostnames  | `CLOUDFLARE_TUNNEL_TOKEN`                    |
| Container registry | repository/package with the runtime image              | pull credential or GitHub token              |
| PostgreSQL         | business database and a separate DBOS database         | runtime credentials via Infisical            |
| S3                 | media bucket and service credential                    | runtime credentials via Infisical            |
| Infisical          | project, environments, path and Machine Identity       | `INFISICAL_TOKEN`                            |
| Grafana Cloud      | stack and Metrics/Logs                                 | write tokens via Infisical                   |
| Sentry             | project                                                | DSN via Infisical                            |
| GitHub Actions     | Environments, secrets, variables and a suitable runner | access to the listed secrets                 |

Create separate credentials and resources for `stage` and `production`. Do not share a cluster,
database user, Infisical identity or deploy SSH key between environments.

## 1. Docker Swarm cluster

1. Prepare servers with Docker Engine and a private network between them. The operator chooses the
   number and size of the servers: the generator does not plan capacity.
2. Initialize Swarm: the listen, advertise and data-path addresses must belong to the private
   network. One manager is acceptable for a pilot; three are needed for quorum.
3. Allow Swarm inter-node traffic (2377/tcp, 7946/tcp+udp, 4789/udp) only within the private
   network. Public 80/443 are not required.
4. Assign each node of the environment the label `zaytra.environment=<environment>`, and with
   `cluster.runtimeNodes` also a unique `zaytra.runtime` label from `requirements.json`.
5. Give the external orchestrator Docker CLI access to a manager node (SSH or a secured Docker
   context). Obtain host keys through a trusted provider channel.

Do not remove or replace a Swarm manager outside the standard quorum management procedure.

## 2. Cloudflare Tunnel

1. Create or choose a Cloudflare account and connect the domain as an active DNS zone.
2. Create the environment's Cloudflare Tunnel.
3. Add the public hostnames from `routes[].hostname` and point them to `http://traefik:8080`.
4. Store the Tunnel connector token in the operator's secret storage and pass it to the executor as
   `CLOUDFLARE_TUNNEL_TOKEN`. The executor creates the Docker secret `tunnel` from it.

Public 80/443 on the servers are not required: `cloudflared` establishes an outbound connection to
Cloudflare and forwards HTTP to Traefik inside Swarm.

## 3. Container registry and images

1. Create a private repository/package for the Zaytra runtime, for example in GHCR.
2. Set up a pipeline that builds `deploy/images/runtime.Dockerfile` and publishes a versioned image.
3. Before deploying, obtain an explicit version tag or a full digest. The `latest` tag is not
   allowed. For production, an immutable reference such as `ghcr.io/ORG/zaytra@sha256:...` is
   recommended.
4. Create a pull-only credential for the external deployment system if the standard `github.token`
   with `packages: read` is not enough.
5. For the chosen CI workflow, configure:
   - the `ZAYTRA_REGISTRY` variable, if the registry is not `ghcr.io`;
   - the `ZAYTRA_REGISTRY_USER` and `ZAYTRA_REGISTRY_PASSWORD` secrets for a private registry.

The official `traefik` and `cloudflare/cloudflared` images do not need to be built in your own
registry. Choose verified versions from Docker Hub and specify explicit version tags or digests in
the environment YAML. Mirroring into your own registry is acceptable for supply chain control, rate
limits or availability, but the framework does not require it.

The runtime image must contain Node 22, production dependencies, the migrations CLI and prebuilt
supergraph files in `/app/infra/federation`. Before production, the image must implement and wire up
`ApplicationAuthRootKeyProvider`; `iamPlatformProviderReady: true` only confirms readiness and does
not create a provider.

## 4. PostgreSQL

For each environment, prepare two physically separate PostgreSQL databases:

1. **Business database** — the Zaytra service schemas. Create a runtime user and grant the
   privileges the application needs. `DATABASE_URL` for the migration must point to the same
   database and have privileges to run migrations.
2. **DBOS database** — DBOS and Workflow Control system state. Create a separate database and a
   `DBOS_DATABASE_URL` credential with privileges to create and modify the `dbos` and
   `workflow_control` schemas.

Required:

- enable TLS; the runtime uses `verify-full`;
- use a certificate from a CA present in the runtime image, or add your CA to the image;
- allow connections from all Swarm nodes;
- set up backups, PITR, retention and a tested restore procedure manually — the framework does not
  do this;
- set connection limits that account for all runtimes, gateways, workers and the migration.

If PostgreSQL uses an IP allowlist, add the cluster node addresses before the first `deploy`.

The runtime environment needs the non-secret `PGHOST`, `PGUSER`, `PGDATABASE`, `PGSSL`, `PGSSLMODE`
and the secrets `PGPASSWORD`, `DATABASE_URL`, `DBOS_DATABASE_URL`.

### Cache: the `cache` schema and epoch change

Cache tag versions and their change journal live in the business database, in the `cache` schema
(`cache.tag_versions`, `cache.tag_changes`, `cache.epoch`, ADR-022). The schema is created by
`zaytra db migrate` before the service migrations; it requires no separate roles or privileges. Each
runtime process holds two more connections to the business database: the version pool
(`cache.versions.pool_max`, 1 by default) and the `LISTEN cache_tag_changes` listener. `LISTEN` does
not work through a transaction pooler: the connection must go to a direct endpoint.

The namespace of L2 values in Upstash includes the database epoch `cache.epoch`. Restoring the
database from a backup brings back the previous epoch and the previous version numbers, so after
**every restore** of the business database, and to **clean up** `cache.tag_versions` (alert
`ZaytraCacheTagVersionsRows`), run the epoch change procedure:

```sql
BEGIN;
TRUNCATE cache.tag_versions;  -- only when cleaning up
UPDATE cache.epoch SET value = gen_random_uuid();
SELECT pg_notify('cache_tag_changes', '');
COMMIT;
```

Processes see the new epoch on the next journal read, clear L1 and the version lease, and switch to
the L2 namespace of the new epoch. The `cache.tag_version_seq` sequence is not reset.

`gateway-admin` caches the admin context with IAM tags and reads tag versions using the `PG*`
variables of its environment. These variables must point to the same business database that IAM runs
on: otherwise the gateway will not see IAM edits and will serve a stale admin context until the TTL
expires.

## 5. S3-compatible object storage

1. Choose AWS S3, Cloudflare R2, MinIO or another compatible service.
2. Create a separate media bucket for each environment, for example `zaytra-stage-media`.
3. Create a service credential with minimal list/read/write/delete permissions on this bucket only.
4. Record the endpoint, region and the provider's required path-style mode.
5. Set up versioning, lifecycle, retention, backups/replication and quotas according to the
   environment's requirements — the framework does not create buckets.
6. If the storage uses an IP allowlist, add the Swarm node addresses.

`S3_ENDPOINT`, `S3_REGION` and `MEDIA_BUCKET` are passed in the environment YAML, while
`S3_ACCESS_KEY` and `S3_SECRET_KEY` are stored in Infisical.

## 6. Infisical and application secrets

1. Create an Infisical project.
2. Create separate `staging` and `prod` environments and the `/zaytra` path, or other values
   consistent with the environment YAML.
3. Create a separate Machine Identity for each environment.
4. Give the identity read-only access only to the corresponding environment and path.
5. Create a universal auth/access token and pass it to the external orchestrator.
6. Fill in the secrets before deploying; reading via the Infisical API v4 is implemented by the
   external orchestrator.

Minimal set of application secrets for the current example:

| Secret                                  | Preparation                                             |
| --------------------------------------- | ------------------------------------------------------- |
| `PGPASSWORD`                            | password of the business database runtime user          |
| `DATABASE_URL`                          | business database URL for the migration                 |
| `DBOS_DATABASE_URL`                     | URL of the separate DBOS database                       |
| `S3_ACCESS_KEY`, `S3_SECRET_KEY`        | media bucket service credential                         |
| `ZAYTRA_WORKFLOW_ADMISSION_SECRET`      | cryptographically random shared workflow control secret |
| `APPS_SECRET_MASTER_KEY`                | separate Apps encryption master key                     |
| `ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN` | random Admin resolver token                             |
| `ADMIN_CONTEXT_PRIVATE_KEY`             | Ed25519 private key in PEM for the Admin context        |
| `ADMIN_CONTEXT_PUBLIC_KEYS`             | JSON map `kid -> public PEM`                            |
| `ZAYTRA_BROKER_TOKEN`                   | active broker token                                     |
| `ZAYTRA_BROKER_TOKENS`                  | agreed set of accepted broker tokens                    |

Do not share signing keys, internal tokens or master keys between stage and production. Store
multi-line PEM values without altering the line breaks. The secret binding names and their
`consumers` must match the environment YAML; the generator rejects incomplete bindings.
`secretsVersion` sets the default version for Docker secret names. For targeted rotation, set
`version` in a specific binding: the other secrets and the tunnel keep the shared version.

Production IAM additionally requires a versioned source of root keys for the platform
`ApplicationAuthRootKeyProvider` and a tested rotation procedure. Merely putting development keys
into Infisical does not lift the IAM production restriction.

## 7. Grafana Cloud

This section is needed only with `observability.mode: grafana-cloud`.

1. Create a Grafana Cloud stack for each environment, or consistently split one stack by the stable
   `environment` and `cluster` labels.
2. Obtain the remote-write endpoint, the Metrics tenant/username and a write token. Store the token
   in Infisical as `GRAFANA_METRICS_TOKEN`.
3. Obtain the Loki endpoint, the Logs tenant/username and a write token. Store the token in
   Infisical as `GRAFANA_LOGS_TOKEN`.
4. Configure dashboards, alerting rules and contact points in Grafana Cloud yourself: the bundle
   does not create them.
5. Set up billing/usage alerts in Grafana Cloud itself.

Only the Alloy services receive the Metrics/Logs write tokens, via Docker secrets.

## 8. Sentry

This section is needed only when the Sentry adapter is enabled in the observability profile.

1. Create a Sentry organization/project for the Zaytra backend and choose the region/data residency.
2. Copy the project DSN into Infisical as `SENTRY_DSN`.
3. Configure retention, issue routing and notification integrations in Sentry manually.
4. If release artifacts or source maps will be uploaded from CI, create a separate auth token with
   minimal release/project permissions. The framework does not use this token.

The admin frontend is not part of the framework bundle: its DSN and source maps are configured in a
separate frontend pipeline.

## 9. External deployment system

The framework does not generate a GitHub Actions workflow or any other deploy executor. The system
chosen by the operator must:

1. Serialize Swarm operations for a single environment.
2. Store credentials as sensitive artifacts.
3. Verify `manifest.json` and not apply a bundle that changed after review.
4. Have a Docker CLI with access to a manager node of the cluster.
5. Obtain SSH host keys through a trusted channel and enable strict host key checking.
6. Resolve secret bindings and create Docker secrets with the names from
   `bindings/secrets.required.json`, without writing the values to logs.
7. Deploy the stacks under the names from `requirements.json` and label each node of the environment
   with `zaytra.environment=<environment>`: routing, telemetry collection and placement of global
   services rely on these names.
8. Run the migration separately from the application stack and handle its failure explicitly.
9. Check the readiness of services, container healthchecks and the Cloudflare Tunnel.

When using GitHub Actions, create the `stage` and `production` Environments, required reviewers for
production and your own workflow with concurrency per environment. A self-hosted runner with a fixed
egress IP is preferred; do not open SSH to the whole internet for a hosted runner.

## 10. What the framework does not create

The following must already exist before the bundle is applied:

- servers, a private network and a Docker Swarm cluster with node labels;
- a Cloudflare account, an active DNS zone, a Tunnel and its public hostnames;
- PostgreSQL business/DBOS databases, users, TLS, backups and network policy;
- S3 buckets, access policy and lifecycle;
- a registry repository and a published runtime image;
- an Infisical project, environments, identities and secret values;
- a Grafana Cloud stack/write tokens and a Sentry project, if observability is enabled;
- the chosen deployment system with access to a manager node.

The framework only describes Docker Swarm workloads in the generated artifacts. It applies nothing
and does not create servers, DNS, Tunnel, external databases, buckets, registry, secret manager,
Grafana dashboards and alerts, backups, billing alarms or the production IAM provider.

## 11. Final preflight

Before the first `deploy`:

- [ ] The Swarm cluster is created on private addresses; nodes have environment and runtime labels.
- [ ] The external orchestrator's Docker CLI is connected to a manager node.
- [ ] The Cloudflare Tunnel is created, the public hostnames match `routes`, and the token is
      available as `CLOUDFLARE_TUNNEL_TOKEN`.
- [ ] The runtime image is published and referenced with an explicit version tag or digest;
      Traefik/cloudflared also use explicit versions, not `latest`.
- [ ] The business and DBOS databases are created; TLS and backups are configured.
- [ ] The media bucket and a restricted service credential are created.
- [ ] The Infisical identity can read all secret bindings of the chosen environment.
- [ ] Grafana/Sentry prerequisites are ready, or observability is explicitly disabled.
- [ ] Node IPs are allowed in PostgreSQL, S3 and other external allowlists.
- [ ] Nodes have outbound access to the registry, Cloudflare, Infisical, PostgreSQL, S3, Grafana and
      Sentry.
- [ ] The generated bundle's `requirements.json` contains no unprepared prerequisites or environment
      variables.

After that, apply the bundle with the chosen external orchestrator. For the next environment, repeat
the preparation with a separate cluster, credentials, databases, buckets and secrets.
