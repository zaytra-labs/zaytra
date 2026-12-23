# Grafana Cloud and Sentry Cloud in Swarm

The `observability.mode: grafana-cloud` profile generates Alloy, host and Swarm exporters, and the
application wiring. Grafana dashboards and alerting rules are not part of the bundle: the operator
configures them in Grafana Cloud themselves, and generating them through Terraform is developed in
the `extensions` branch. If the section is absent, the application configuration from the input YAML
is kept. `mode: disabled` explicitly turns off the application adapters and does not generate
monitoring services.

Load the security rules from [security-alerts.yml](../observability/security-alerts.yml) and connect
their receivers as described in the [on-call runbook](../observability/SECURITY_RUNBOOK.md).

## Inputs

Add the following section to the environment YAML. Replace the endpoints and tenant IDs with
verified values. Images use explicit version tags; `latest` is not allowed. The Alloy version must
support the components in use; the configuration uses stable Alloy 1.19 components.

```yaml
observability:
  mode: grafana-cloud
  cluster: zaytra-stage
  alloyImage: grafana/alloy:v1.19.2
  nodeExporterImage: quay.io/prometheus/node-exporter:v1.12.1
  detail: redacted # diagnostic — only for environments without real data
  metrics:
    endpoint: https://YOUR_METRICS_HOST/api/prom/push
    username: "123456"
    tokenSecret: GRAFANA_METRICS_TOKEN
    intervalSeconds: 30
    sampleLimit: 20000
  logs:
    endpoint: https://YOUR_LOGS_HOST/loki/api/v1/push
    username: "654321"
    tokenSecret: GRAFANA_LOGS_TOKEN
    maxLineBytes: 16384
    rate: 500
    burst: 1000
    level: info
  sentry:
    dsnSecret: SENTRY_DSN
    errorsSampleRate: 1
    tracesSampleRate: 0.02
    captureExpectedErrors: false
```

`detail: diagnostic` keeps error texts, fields, causes and full stack traces in logs and Sentry;
secrets are masked by key and by pattern (see `specs/docs/packages/observability/runtime.md`). The
generator rejects `diagnostic` when `ZAYTRA_ENVIRONMENT: production`. `logs.level` sets
`ZAYTRA_LOG_LEVEL` and `observability.logging.level`. `captureExpectedErrors` sends 4xx, validation
and auth errors to Sentry at the `warning` level. For `diagnostic` with the `debug` level, increase
`maxLineBytes`, `rate` and `burst`: Alloy drops long lines and anything over the rate.

`ZAYTRA_VERSION` and `ZAYTRA_COMMIT` (git SHA) are required in `env`. Sampling is set explicitly and
does not depend on the environment name. The runtime receives YAML, the gateway receives matching
flags/env. Gateway health port: admin 4101. Health/metrics are not published through the edge.

Add separate bindings in `secrets` (the values are not specified here):

```yaml
secrets:
  GRAFANA_METRICS_TOKEN:
    source: env
    key: GRAFANA_METRICS_TOKEN
    consumers: [alloy-metrics]
  GRAFANA_LOGS_TOKEN:
    source: env
    key: GRAFANA_LOGS_TOKEN
    consumers: [alloy-logs]
  SENTRY_DSN:
    source: env
    key: SENTRY_DSN
    consumers:
      [
        runtime-monolith,
        runtime-aggregate-workers,
        runtime-background-workers,
        gateway-admin,
        migration,
      ]
```

The list of Sentry consumers must match all runtimes from the input topology, the gateway and the
migration: the shared YAML is parsed in full. `source: infisical` with an existing resolver can be
used. Write tokens are given only to the corresponding Alloy services. Only the application receives
the DSN. The external deployment system loads the values into Swarm secrets; they are not present in
the bundle or the service environment.

The Grafana Cloud stack with Metrics/Logs and the Sentry project are prepared in advance. This
runbook is also included in the bundle as `observability/RUNBOOK.md`.

## Generation and application

A regular `zaytra deploy generate` emits `configs/alloy-*.alloy` and four monitoring services. All
files are included in the manifest hash. The framework does not apply these artifacts: the external
orchestrator must install the Swarm services and create the secrets.

The metrics collector runs as a single replica and discovers each task through Swarm DNS in the
encrypted internal overlay. Therefore histogram/counter samples are not duplicated per node. Losing
a node causes rescheduling; the WAL on the lost node is not carried over. This is not an HA
collector. The log collector is a global service on every active node of the environment. The runner
takes global services into account when waiting for readiness. The Alloy healthcheck checks the
local `/-/ready`, not Cloud availability.

Alloy joins lines that start with whitespace to the previous entry of the stream
(`stage.multiline`): multi-line stderr from Node and third-party libraries becomes a single entry.
The `e2e_test` field is passed as structured metadata together with `trace_id`, `request_id`,
`workflow_id`.

Logs use the standard Docker data-root `/var/lib/docker`, a read-only mount of the containers
directory and the `json-file` driver with 20 MB × 5 files rotation. The Docker socket is not mounted
into Alloy. JSON attrs from container labels select only the relevant environment. Alloy logs are
not re-read by Alloy itself. Read positions are stored in a local named volume and survive a regular
agent update. Platform logs keep their original text; the privacy of application logs is ensured by
the Zaytra adapter. Do not write credentials to stdout of migrations and platform services.

The metrics WAL is limited to two hours; the queue is limited to four shards. Log delivery uses
bounded retries and buffers, without the experimental Loki WAL. Telemetry may be lost during
prolonged Cloud unavailability, Docker log rotation or node loss. Application operations continue.
None of these queues is a store for audit/business events.

## Swarm and host monitoring

The profile collects host, container and Swarm state metrics. No additional write tokens are
required. The sections below describe what to rely on in the dashboards and alerting rules that the
operator creates in Grafana Cloud.

- `node-exporter`: a global service with a versioned image; reads the host `/proc`, `/sys` and
  filesystems through a read-only `/host` with `rslave`. Explicit set of collectors: CPU, RAM, load,
  disk I/O, filesystem bytes/inodes/read-only, pressure, vmstat/OOM, file descriptors, time, uname.
  The container hostname matches the Swarm node name. Host network collectors are disabled: in the
  overlay they would show the container's namespace. This is not monitoring of physical NICs, NTP
  sync or systemd.
- `swarm-collector`: a global service on the same versioned Node 22 runtime image; the entrypoint is
  replaced by a standalone script from a Swarm config, and the application and its secrets are not
  started. On every node it collects Docker stats, health, OOM and restart count; on managers it
  additionally collects nodes/services/tasks. CPU, memory working set and limit, RX/TX and block I/O
  refer to containers. The availability of individual stats depends on the kernel/cgroup; missing
  optional fields are not replaced with zeros.
- Swarm shows ready/active/drain, reachable managers and the leader, desired/running replicas,
  pending tasks, paused/rollback_paused and recent failures. Desired/running come from the Engine
  ServiceStatus, which accounts for placement constraints of global services. Snapshots from
  different managers are combined via max/min, not summed. Quorum is calculated over **all**
  managers of the cluster. Workloads are limited to the environment's app/platform stacks; one-off
  migration stacks are excluded.

The Docker API must support a version in the 1.41–1.46 range; the collector negotiates the version
via `/version`. Each scrape is limited to 8 seconds, a request to 3 seconds and 16 MiB of response,
concurrency to 8 containers, and a snapshot to 200 containers per node, including retained stopped
containers. A limit/API error or an incomplete snapshot yields `*_collection_success = 0`, without
re-emitting old data. `/ready` checks the HTTP server process, not Docker health. API unavailability
does not cause an agent restart loop and is diagnosed by a separate alert. Only GET `/metrics` and
`/ready` are available over HTTP.

The exporters and Alloy metrics are connected by a separate encrypted overlay `monitoring`, with no
published ports, no Traefik routes, no application access and no cloud credentials for the
exporters. Only `swarm-collector` gets `/var/run/docker.sock`. **A read-only socket mount does not
restrict the Docker API:** access remains root-equivalent despite `cap_drop: ALL` and a read-only
rootfs. The collector uses a fixed set of GET endpoints and is not a Docker proxy. The image and the
script config are part of the trusted platform; do not add untrusted containers to this network and
do not publish port 9323.

When sizing nodes, account on each node for 300 millicpu / 640 MiB for logs + the two exporters,
plus one Alloy metrics replica at 250 millicpu / 512 MiB. These are reservations, not the sum of
limits. The container ID is needed for correct counter resets when tasks are replaced, but it
increases cardinality with frequent rollouts. Arbitrary Docker labels, environment, task error
messages and secrets do not end up in metrics. Swarm history rotation may remove a short-lived
failed task before the scrape: failures are a window over the retained history, not a durable
counter. A container OOM is visible while its retained container exists; the host
`node_vmstat_oom_kill` additionally detects OOMs missed between scrapes. Swarm usually creates a new
container instead of restarting the old one: crash loops are detected from the history of
failed/rejected tasks, not only from Docker RestartCount.

## swarm-nodes

Check `docker node ls`, connectivity between nodes and the Docker daemon. For a down node, first
restore the network/host; do not remove a manager without a quorum recovery procedure. Drain/pause
raises a warning after 15 minutes: for planned maintenance, create a silence with an end time. Do
not disable the rules permanently. Eligible nodes for global collectors are ready + active with the
environment label.

## swarm-quorum

Critical reports a loss of quorum, of the leader, or of headroom for the next failure. For
production, use three managers in different failure domains. A single manager intentionally triggers
`quorum at risk`, since it tolerates no failures. Cross-check reachability from each available
manager node. When quorum is lost, the Engine may stop responding on the manager API: this is
detected separately by the `Swarm manager monitoring missing` rule rather than treated as zero
managers. Do not run `--force-new-cluster` automatically. First restore the majority and check the
leader.

## swarm-services

Check `docker service ps --no-trunc <service>` and `docker service inspect <service>`: resources,
placement, image pull, healthcheck and update status. Correlate with the logs of the corresponding
runtime. Missing replicas/pending for more than 5 minutes, an update blocked for more than a minute
and more than two failures in the retained history of the last 10 minutes trigger alerts. An
unhealthy healthcheck is critical after 2 minutes. For the duration of an agreed
stop/migrate/deploy, use a time-limited silence: the framework does not create automatic silences
and does not hide a prolonged migration.

## swarm-resources

CPU >90% for 15 minutes, available RAM <10%, working set >90% of the container limit and throttling
in more than 25% of periods require a review of capacity and limits. OOM is an immediate critical.
Disk avail <15% is a warning, <5% is critical; inode <10% and a read-only filesystem have separate
alerts. The disk fill forecast uses 6 hours of history and applies when free space is <20%. Do not
run `docker system prune` automatically: first find out who owns the data, check Docker log rotation
and the Alloy WAL. With clock skew >30 seconds, check the host time synchronization.

## swarm-monitoring

Check `up`, `node_scrape_collector_success`, `zaytra_docker_engine_up` and
`zaytra_*_collection_success`. Detect missing DNS targets by comparing the number of successful
scrapes with the number of eligible nodes from Swarm; set the expected number of manager collectors
in the rule according to the actual number of managers in the cluster. So that a partial manager API
failure and a complete absence of collection are not hidden, do not use `no_data_state: OK` in these
rules: add `or vector(0)` in the managers rule, and compute the general telemetry absent in Grafana
Cloud. On API errors, check socket permissions, API compatibility, collector limits and Docker logs.
Exceeding sampleLimit breaks the whole scrape, so it needs a count-based alert. Do not increase the
budgets until churn/stuck containers are resolved. A failure of the whole Grafana Cloud requires an
independent watchdog. The central Alloy remains a single replica; its WAL history is not replicated.

## targets

If an alert reports missing expected replicas, check the Swarm service tasks, the healthcheck, the
`tasks.zaytra-<env>-app_<service>` DNS and the reachability of the health port from the internal
overlay. The absence of all DNS targets must also be detected by the rules. Compare the expected
replicas with the environment YAML; native overrides of the replica count require a matching update
of the alert rules.

## collectors

Check the timestamp of the last successful snapshot, collector errors and the connection to DBOS.
Queue gauges are global for the shared DBOS database: in a dashboard take the max of fresh
snapshots, not the sum. Workflow completion means the end of a body attempt, not a durable business
result.

## pipeline

Check Alloy readiness, logs, remote-write pending/failed samples and Loki dropped entries. 401/403
usually call for checking the tenant ID and the write token; 429 calls for checking the ingestion
budget. Check disk space for Docker logs and Alloy volumes. After Cloud recovers, check that the
queue is draining. The telemetry absent alert is computed in Grafana Cloud and works when sending
stops entirely. For a failure of Grafana Cloud itself, use an independent external watchdog and
notification channel.

## budgets

The number of samples per scrape and the log sending rate in the dashboard give a load estimate, not
an exact Grafana Cloud bill. Set up billing alerts in the Cloud account separately. Increasing the
scrape frequency increases DPM. The environment/cluster/runtime labels are stable; version/commit
are only in runtime_info. Request/trace/workflow IDs are structured metadata of logs, not labels.
Exceeding sampleLimit makes the scrape fail; fix cardinality first, then raise the limit. Exceeding
line/rate limits causes an explicit drop and an alert.

## gateway

System GraphQL errors are counted regardless of HTTP 200. Find the correlation ID in logs and
Sentry, check the upstream runtime and the broker. The 5% threshold is a technical alarm, not an
SLO. Dashboards use only infrastructure metrics, without domain collectors or tenant labels.

## Traces and additional sources

Errors and performance traces are sent directly to Sentry Cloud by the existing SDK adapters. Alloy
does not receive Sentry envelopes; Tempo/OTLP are not enabled. The admin frontend is not part of the
Swarm bundle; its Sentry build-time vars and source maps are configured in a separate frontend
pipeline. External synthetic probes, physical network interface metrics and exact billing alerts
require separate sources. Retention is set in the Cloud stack. This profile does not replace
monitoring of external PostgreSQL/Redis, checking the public endpoint from the internet, or
independent verification of notification delivery.

## Environment acceptance

Before production, confirm on stage: targets of all runtimes/gateways are visible in Cloud; a JSON
log with a request_id can be found by search; a test unexpected error appeared in Sentry;
error/traces sampling is independent; stopping a collector triggers an alert; an expired write token
does not change application readiness; an alert is delivered through a contact point; after a
restart the log collector resumes reading; after secret rotation the old token is not used. These
network checks require real accounts.

For Swarm, additionally confirm on Ubuntu/cgroup v2: node-exporter sees the host CPU/RAM and the
Docker data-root filesystem (not the container overlay); container stats match
`docker stats --no-stream`; each manager emits a snapshot without doubling dashboard values; a
drain/down node, stopping one exporter, a disappearing DNS target, a Docker API failure and a paused
update deliver the corresponding alerts; after recovery they are resolved. On a test workload, check
OOM, healthcheck failure and a crash loop. Separately check manager failover, loss of the majority,
Alloy rescheduling and delivery of telemetry-absent through an external Cloud contact point. Only
after that is the profile accepted for a specific production environment.

Contract sources: [Docker Engine API](https://docs.docker.com/reference/api/engine/version/v1.46/),
[Swarm administration](https://docs.docker.com/engine/swarm/admin_guide/),
[node_exporter](https://github.com/prometheus/node_exporter).
