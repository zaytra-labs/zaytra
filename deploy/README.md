# Deploying Zaytra

This directory contains shared build artifacts and the deployment configuration generator.

## Structure

| Directory                                      | Purpose                                                        |
| ---------------------------------------------- | -------------------------------------------------------------- |
| `images`                                       | Shared runtime and documentation Dockerfiles                   |
| `runtime`                                      | Shared application configuration and monolithic runtime launch |
| `framework`                                    | Generator of declarative Swarm artifacts                       |
| `observability`                                | Prometheus alerting rules for security                         |
| [Security history](security-history/README.md) | Managed export, reconciliation and archive protection          |

Generating artifacts for different environments is described in
[framework/README.md](framework/README.md). The `zaytra deploy generate` command prepares stacks for
an existing Docker Swarm cluster; it does not create cloud resources and does not run builds or
tests. Cloud infrastructure recipes (Terraform, providers, Grafana dashboards) are not part of the
first release and are developed in the `extensions` branch.

Environment profiles are stored in `environments/<name>/` and are not committed to the repository
along with secrets: `*.env` files are ignored. Profile template:
[framework/examples/stage.yml](framework/examples/stage.yml).

The shared application configuration is in [runtime/config.yaml](runtime/config.yaml). It is used by
the schema build for the runtime image and by the example Swarm profile.

The full list of accounts, projects, API credentials and external resources that the operator must
create before applying the generated artifacts is in [PREREQUISITES.md](PREREQUISITES.md).

## Operations

- [Rotating keys and responding to a leaked key](framework/KEY_ROTATION.md)
- [Security signals: on-call runbook](observability/SECURITY_RUNBOOK.md)
- [Emergency access](framework/EMERGENCY_ACCESS.md)
- [Data classes, retention and deletion](framework/DATA_RETENTION.md)
- [Recovering an installation](framework/RECOVERY.md)
