---
tags:
  - configuration
  - devops
related:
  - specs/docs/configuration/bootstrap-config
  - specs/docs/configuration/deployment-profiles
---

# Generating deployment artifacts

The `zaytra deploy generate` command takes Zaytra YAML, an environment profile and a directory of
user overrides. The result is a declarative directory of Swarm stacks and container runtime
artifacts for an existing Docker Swarm cluster. The generator does not run deployment commands and
does not require cloud credentials.

The application topology belongs to Zaytra YAML; the generator reads it through the same contract as
the runtime (`@zaytra/service-config`), so anchors, merge keys and placeholders are interpreted the
same way. The environment profile goes through strict Zod validation: unknown keys and variables
that the stack controls are rejected. The profile defines images, runtime and migration
requirements, external dependencies, the secret set version and secret sources. The user changes the
workload via Compose overrides. Secret values are not part of the bundle: resolving them and
creating Docker secrets belong to the external deployment system. At the same time, the stack files
are usable without transformation — each config is declared as a bundle file with a
content-addressed name, and each secret is declared external with a name from
`bindings/secrets.required.json`. Stack names, network names and the node label are published in
`requirements.json`, and `manifest.json` records the commit and input checksums and makes generation
reproducible.

The first backend uses Swarm, mandatory Traefik and Cloudflare Tunnel. Servers, Swarm and the tunnel
itself are prepared by the operator: the connector token is passed to the executor in
`CLOUDFLARE_TUNNEL_TOKEN` and becomes the Docker secret `tunnel`. Provisioning servers at cloud
providers (Terraform, cloud-init, Swarm bootstrap) is not part of the first release and is developed
in the `extensions` branch. The framework does not generate a full deploy executor or CI workflow;
building images, applying artifacts and testing are not part of generation.

`cluster.runtimeNodes` pins each runtime to its own server: the profile lists all runtimes with a
single replica, the stack file gets a constraint on the `zaytra.runtime` label, and node labels are
published in `requirements.json`.

The input contract, constraints and startup order are described in the
[framework guide](../../../deploy/framework/README.md). An example environment is in
`deploy/framework/examples/stage.yml`.

Swarm supports `observability.mode: grafana-cloud`: the generator aligns the application config and
gateway env, and adds a separate Alloy metrics collector and global log collectors. A global
node-exporter and a Docker/Swarm collector gather host/container resources and orchestrator state in
a separate monitoring network. Grafana dashboards and alerting rules are not part of the bundle. The
input contract, secret consumers and operational constraints are described in the
[observability runbook](../../../deploy/framework/OBSERVABILITY.md). Errors and performance traces
are sent to Sentry Cloud; Grafana receives metrics/logs.
