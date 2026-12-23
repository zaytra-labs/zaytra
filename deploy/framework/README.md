# Zaytra deployment artifact generator

`zaytra deploy generate` turns Zaytra YAML, an environment profile and optional overrides into a
declarative bundle for an existing Docker Swarm cluster with Traefik and Cloudflare Tunnel.

The framework only generates files. It does not create servers or Docker Swarm, does not call cloud
APIs, does not resolve secret values, does not apply stack files and does not ship a CI workflow or
a deploy executor. These actions belong to the operator and the external deployment system.
Provisioning servers with cloud providers (Terraform, cloud-init, Swarm bootstrap) is not part of
the first release and is developed in the `extensions` branch.

The accounts, projects, credentials and external resources that must be prepared in advance are
listed in the [shared preflight](../PREREQUISITES.md).

## Generation

Copy `examples/stage.yml` to the environment file `deploy/environments/<name>/environment.yml` (the
operator creates the directory; it is not stored in the repository) and replace `REPLACE_*`, the
domains and the external dependency parameters. Pass Zaytra YAML with the runtime topology as
`--config`. The config is parsed by the same contract as the runtime (`@zaytra/service-config`):
anchors, `<<` merge keys and the `${VAR}` placeholder syntax are identical.

The environment profile goes through strict validation: unknown keys are rejected, as are variables
managed by the stack itself (`NODE_ENV`, `CONFIG_FILE`, `ZAYTRA_RUNTIME`, `ZAYTRA_INSTANCE`,
`ZAYTRA_DEPLOY_SERVICE`, `TUNNEL_POD_CIDR`). The error message lists all violations at once.

```bash
yarn zaytra deploy generate \
  --config deploy/runtime/config.yaml \
  --environment deploy/environments/stage/environment.yml \
  --overrides deploy/framework/examples/overrides
```

`--overrides` is optional. The output path cannot be set: the bundle is always written to the
`release` directory next to the environment profile, for example
`deploy/environments/stage/release`, and is replaced entirely on every generation. The new bundle is
built in a temporary directory and replaces the previous one only after it has been written
successfully.

The `release` directory is not stored in git (`deploy/.gitignore`). Generation is deterministic, so
any past release can be reproduced from its commit: the inputs (environment profile, Zaytra YAML,
overrides) and the generator itself are in the repository. The `examples/stage.yml` example is a
template to fill in, not a ready-to-use environment profile.

Images for the runtime, Traefik, cloudflared and observability components are specified as full
references with an explicit version tag or a `sha256` digest; the mutable `latest` tag and
references without a version are not allowed. The generator does not check the registry and does not
build images. A digest is recommended for a reproducible production release. The runtime image must
contain Node 22, production dependencies, the migrations CLI and prebuilt supergraph files in
`/app/infra/federation`.

A runtime that hosts IAM needs the secret `IAM_APPLICATION_AUTH_ROOT_KEYS` and the variable
`IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION`. The generator rejects a profile without them. Key
versions are replaced as described in [KEY_ROTATION.md](KEY_ROTATION.md).

## Bundle contents

| Path                             | Purpose                                                           |
| -------------------------------- | ----------------------------------------------------------------- |
| `manifest.json`                  | Normalized profile and SHA-256 of the bundle files                |
| `requirements.json`              | Contract for tools, credentials and external dependencies         |
| `swarm/*.generated.json`         | Application, platform and migration stack files                   |
| `configs/`                       | Zaytra config, Traefik routes, endpoints and observability config |
| `bindings/secrets.required.json` | Docker secret names, sources and consumers, without values        |
| `bindings/configs.required.json` | Docker config names, bundle files and mount points                |
| `runtime/launch.cjs`             | Container launcher that loads Docker secrets                      |
| `runtime/swarm-collector.mjs`    | Observability collector, if Grafana Cloud is enabled              |
| `observability/`                 | Observability runbook, if Grafana Cloud is enabled                |

`launch.cjs` and `swarm-collector.mjs` are container runtime artifacts. They do not manage
infrastructure and do not apply the bundle.

## Cluster

The operator prepares the servers, the private network and Docker Swarm (see the
[shared preflight](../PREREQUISITES.md)). The generator does not plan capacity: the operator chooses
the number and size of nodes, taking into account the reservations from `runtimeRequirements`,
`adminRequirement`, `gatewayRequirement` and `migrationRequirement`.

One manager is acceptable for a pilot; three are needed for quorum. Having three managers does not
by itself guarantee application capacity after a node is lost. Removing and replacing a manager
requires a separate operational procedure.

`cluster.runtimeNodes` enables the "one runtime per server" rule. In the profile, all listed
runtimeRequirements must have `replicas: 1`; the stack file pins each runtime with a constraint on
`node.labels.zaytra.runtime`, and the node labels are published in `requirements.json` →
`runtimeNodes`. Gateways and monitoring are placed on the same servers.

## Overrides

Only Swarm overrides are allowed:

- `swarm/application.override.yml`;
- `swarm/platform.override.yml`;
- `swarm/migration.override.yml`;
- the same names with the `.yaml` extension.

The framework copies overrides but does not merge or validate them through Docker Compose. The
external orchestrator must pass the generated file first and the override second, and check the
result with `docker compose config` before changing running workloads: `docker stack config` does
not check references to configs and secrets.

## Secrets and bindings

`env` contains only non-secret strings. `secrets` specifies `source`, `key` and `consumers`. The
generator checks consumer names and the completeness of bindings, but never reads the values
themselves.

Each process receives only the secrets it uses. The generator derives the use from the services a
runtime hosts and from the configuration the process reads, and rejects both a missing consumer and
an unused one:

| Process         | Secrets                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------- |
| Runtime         | Its services' configuration, workflows, broker and cache. IAM and Apps keys only as a host  |
| `gateway-admin` | `ADMIN_CONTEXT_PRIVATE_KEY`, `ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN`                        |
| `admin`         | OAuth client secrets and cookie keys of Admin and Ops, `OPS_GATEWAY_TOKEN`                  |
| `migration`     | Database credentials                                                                        |

The Sentry DSN goes to every application process. A project service can read its own secret: bind it
to the runtime that hosts the service. All services in one runtime share its environment, so services
with a different level of trust need separate runtimes.

`bindings/secrets.required.json` is the contract for the external orchestrator. For each key it
specifies the Docker secret name (`zaytra-<environment>-<key>-<secretsVersion>`), the value source,
the mount path and the consumers. The orchestrator must resolve the value from the given source and
create the secret with exactly this name: the stack files reference it as external. Rotation is done
by releasing a bundle with a new `secretsVersion`, not by overwriting an existing secret. The
operator passes the Cloudflare Tunnel connector token to the executor in `CLOUDFLARE_TUNNEL_TOKEN`;
the executor creates the secret `zaytra-<environment>-tunnel-<secretsVersion>` from it, and that
secret is passed only to `cloudflared`. The bootstrap order before the first stack deploy is listed
in `requirements.json` → `bootstrap`.

`cloudflared` runs as two connectors on different nodes (`max_replicas_per_node: 1`), is updated
`start-first` and is checked with `cloudflared tunnel ready` via the loopback metrics endpoint
`127.0.0.1:2000`: a task is considered healthy only while it has an active connection to the
Cloudflare edge.

The secret value is the file contents without one trailing newline: the launcher strips it so that
exporting from a secret store does not corrupt the value, and preserves multi-line keys verbatim.

`bindings/configs.required.json` is the configs contract. A Docker config name is content-addressed
(`zaytra-<environment>-<source>-<sha256[0:12]>`), so changing a bundle file by itself produces a new
config and a rolling update. The stack files declare each config as a bundle file, and applying them
does not require creating configs manually beforehand.

`configs/bindings.json` is not a duplicate of the contract but a launcher runtime artifact: it tells
the process which variables to read from the mounted secrets.

The container's `runtime/launch.cjs` reads the mounted `/run/secrets/*` files, moves the resolved
values into the child process environment, creates an updated supergraph in a temporary directory
inside the container and passes its path to the gateway. The original file in the image stays
read-only for the unprivileged user. The launcher also forwards signals to the application process.

## External orchestrator contract

The framework intentionally does not prescribe a specific executor or CI provider. The system that
applies the bundle must itself provide at least:

1. Verification of `manifest.json` and file integrity.
2. Access to a manager node of the prepared Docker Swarm with SSH host key verification.
3. Creation of encrypted overlay networks and the node label from `requirements.json`.
4. Creation of Docker secrets with the names from `bindings/secrets.required.json`.
5. Validation of the final stack files with overrides applied.
6. Serialization of deploys for a single environment.
7. The order `platform → stop application → migration → application`.
8. Confirmed stopping of the migration on error and an explicit recovery strategy.
9. Checks of replica count, container healthchecks and Cloudflare Tunnel readiness.
10. Release auditing, retention of old configs/secrets and secure storage of sensitive data.

Automatic rollback of an incompatible DB schema is not supported. If a migration fails, the
application must stay stopped until the operator decides.

## Names and labels

Traefik addresses services via Swarm VIP DNS, Alloy via `tasks.<stack>_<service>`, and observability
placement via a node label. Therefore the names are part of the contract and are published in
`requirements.json`:

| Object                 | Name                               |
| ---------------------- | ---------------------------------- |
| Application stack      | `zaytra-<environment>-app`         |
| Platform stack         | `zaytra-<environment>-platform`    |
| Migration stack        | `zaytra-<environment>-migration`   |
| Internal network       | `zaytra-<environment>-internal`    |
| Edge network           | `zaytra-<environment>-edge`        |
| Environment node label | `zaytra.environment=<environment>` |

A stack deployed under a different name leaves the routes without a backend, and a node without the
label gets no global collector; both show up as a silent failure.

## Reproducibility

`manifest.json` records the generator version, the commit, the SHA-256 of both input files and a
supergraph verification flag. The bundle is deterministic: regenerating from the same inputs
produces the same files. For the canonical `deploy/runtime/config.yaml` the generator additionally
checks the subgraph endpoints against the composed supergraph of the working tree, so that a name
mismatch does not surface only when the gateway starts.

## Observability

With `observability.mode: grafana-cloud` the generator adds Alloy services, node-exporter, the Swarm
collector and their config artifacts. Grafana dashboards and alerting rules are not part of the
bundle. The detailed contract is described in [OBSERVABILITY.md](OBSERVABILITY.md).

The framework does not create or apply external PostgreSQL, the DBOS database, S3, the registry,
secret storage or backups.
