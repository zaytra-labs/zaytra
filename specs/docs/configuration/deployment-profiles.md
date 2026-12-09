---
tags:
  - configuration
  - devops
related:
  - specs/docs/configuration/bootstrap-config
  - specs/docs/configuration/federation-config
  - specs/docs/architecture/configuration
---

# Deployment profiles

Docker Swarm artifacts for a ready cluster are created with the `zaytra deploy generate` command.
The entry point is [deploy/framework/README.md](../../../deploy/framework/README.md), and an example
environment profile is `deploy/framework/examples/stage.yml`. The shared application configuration
is in [deploy/runtime/config.yaml](../../../deploy/runtime/config.yaml).

The topology is defined in `runtimes` of the application configuration. The environment profile
defines images, replica counts, application and migration resources, external dependencies,
`secretsVersion` and secret sources. The rules for splitting API, workers and scheduler are
described in [[specs/docs/configuration/service-runtime-routing]]. All replicas of a stack must
receive the same `ZAYTRA_WORKFLOW_ADMISSION_SECRET`.

The `stage` and `production` environments use separate clusters, databases and credentials. The
preliminary setup is described in [deploy/PREREQUISITES.md](../../../deploy/PREREQUISITES.md). Cloud
infrastructure recipes (Terraform, providers, Grafana dashboards) are not part of the first release
and are developed in the `extensions` branch.

The generator does not perform deployment, migrations or image builds and does not create a CI
workflow. Applying artifacts and the release order belong to the external deployment system. The
GitHub Actions workflow `build-services.yml` builds and publishes a single runtime image with the
services, gateway and Admin, only manually: Actions → Build Zaytra runtime → Run workflow → choose a
branch. The build uses the commit of the selected branch at launch time; the image tag has the form
`sha-<full commit SHA>`. The repository has no ready-made workflows for automatic deployment of
stage, production or PR previews.
