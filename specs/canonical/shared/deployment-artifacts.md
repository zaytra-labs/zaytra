---
id: "dp7k"
type: shared
title: Zaytra deployment artifacts
owners:
  - cli
tags:
  - deployment
  - infrastructure
---

## Requirements

### BR-dp7a — Generation is separate from execution

The generator must create a self-contained set of artifacts from the application configuration and
the environment profile without calling cloud APIs, running builds, or changing infrastructure. The
output is always the `release` directory next to the environment profile. It belongs to the
generator: each successful generation must replace it as a whole, and a failed one must leave the
previous release unchanged.

#### SC-dp7a — Preparing a release locally

An operator passes the configuration and the profile. The generator writes to `release` the stack
files, the configuration, the secret and config contracts, and the manifest. No cloud credentials
are required, and no resources are created.

#### SC-dp7b — Generating a release again

An operator generates a release when `release` already exists. The new release replaces it, and no
file of the previous one remains. If generation fails, the previous release is preserved.

### BR-dp7e — The application configuration is read the same way by the generator and the runtime

The generator must parse the application configuration with the same contract as the runtime:
anchors, merge keys, and the environment value substitution syntax are the same. The environment
profile must be rejected for an unknown key and for a variable whose value is managed by the
deployment stack.

#### SC-dp7f — Configuration with merge keys

An operator passes a working configuration in which some runtimes are described through merge keys.
Generation succeeds, and in the configuration artifact each runtime contains its own role and port
values as the runtime sees them.

#### SC-dp7g — A profile with an unknown key

An operator specifies in the profile a typo in a section name and a variable that is managed by the
stack. Generation is rejected, the message lists both violations, and the output directory is not
created.

### BR-dp7f — Stack files are applicable without transformation

Every config and secret referenced by a service must be declared in a stack file: a config as a
bundle file with a content-dependent name, and a secret as an external declaration with a name that
includes the version of the environment's secret set. Literal substitution characters in arguments
and healthchecks must reach the container unchanged.

#### SC-dp7h — Checking the stack with the Compose tool

An operator checks the generated stack files with the Compose tool. The check succeeds, references
to configs and secrets resolve, and the executor's variable substitution is not performed.

#### SC-dp7i — Changing the application configuration

An operator generates a bundle with a changed application configuration. The config name differs
from the previous one, so applying the stack updates the services, while the previous config version
remains available.

### BR-dp7g — Naming conventions are published in the contract

The stack names, network names, and the environment node label, on which routing, telemetry
collection, and placement of global services depend, must be published in the bundle requirements
together with the release order.

#### SC-dp7j — The executor prepares the environment

The executor prepares the environment according to the bundle requirements. It gets the stack and
network names and the node label from the requirements artifact without deriving them from the
contents of the generated files.

### BR-dp7h — The generation output is reproducible and linked to the source code

Regenerating from the same inputs must produce the same set of files. The manifest must record the
generator version, the state of the source repository, and the checksums of the input files.

#### SC-dp7k — Regenerating a release

An operator generates a bundle twice from the same configuration and the same profile. The file
checksums match, and the manifest contains the source repository commit and the input checksums.

### BR-dp7b — Stack changes are specified by native artifacts

User Compose overrides of stack files must be preserved without conversion into the framework's own
language and applied by the execution tool. Overrides in other formats are rejected.

#### SC-dp7c — Changing the number of replicas

An operator overrides the number of runtime replicas in a Swarm override. The bundle contains the
original override, and the executor applies it on top of the generated stack file.

### BR-dp7c — Secret values are resolved at deployment

The generator must store only secret bindings. The executor must pass application secrets through
Swarm secrets and attach them to the specified consumers.

#### SC-dp7d — Delivering the database password

The password exists in the environment's store. The bundle contains the source name and the list of
consumers, but not the value. On deploy, a Swarm secret version is created that is available only to
the specified services.

### BR-dp9a — IAM keys are part of the deployment contract

A profile whose runtimes host IAM must bind the versioned root keys as a secret of every such
runtime and must set the active version. Generation must be rejected when either is missing, and
when the keys are given as a non-secret value. An assertion by the operator must not replace the
binding. The bundle and the messages must name the keys without their values.

#### SC-dp9a — A profile without IAM keys

An operator generates a bundle for a runtime that hosts IAM without binding the root keys, with an
invalid active version, or with the keys among the non-secret variables. Generation is rejected with
the name of the missing setting, and no output directory is created.

### BR-dp9b — A process receives only the secrets it uses

The generator must derive the consumers of each secret from the services that the process hosts and
from the configuration that it reads. A missing consumer and a consumer that does not use the secret
must be rejected. A runtime may bind a secret unknown to the platform for its project services. The
gateway, the Admin server and the migration must not.

#### SC-dp9b — An unused key in the gateway

An operator adds the gateway to the consumers of the Apps master key and the object storage
credentials. Generation names the process and the unused secret and stops. With the shipped profile
the gateway receives its signing key and resolver token, and the migration receives the database
credentials.

### BR-dp7d — Migrations run after the application is stopped

The executor must stop the old runtimes and gateways before running migrations. If a migration
fails, the application must remain stopped; a successful release is not recorded.

#### SC-dp7e — Migration error

A release is started in an existing environment, and its migration fails. The executor returns an
error, keeps the migration stack for diagnostics, and does not start the new application version.

### BR-smw1 — Monitoring reflects the Swarm infrastructure

An enabled Grafana Cloud profile must set up collection of host, container, and Swarm state metrics.
Snapshots of one cluster from several managers must not be summed.

#### SC-smw1 — A replica failure in a cluster with several managers

Three manager nodes report the same desired number of service replicas. After a replica fails, the
metrics show the real number of desired and running replicas, without multiplying by the number of
managers.

### BR-smw2 — A monitoring failure does not mean the cluster is healthy

The collector must report Docker API unavailability as a collection error. On a collection error,
old metrics must not be served as a fresh successful snapshot. The Docker API must not be published
as an HTTP proxy or attached to application containers.

#### SC-smw2 — The manager API is unavailable

After a successful collection, the manager's Docker API stops responding. The collector reports a
collection error, does not repeat old service state values, and does not reveal the contents of the
API error.

### BR-dp8a — The project image is built from the platform package and the project build

A customer project image must contain the platform only from the installed `zaytra` package and the
project units only from `.zaytra/build/`; one image serves all project process modes. The image's
supergraph must be composed from the configuration passed at image build time and read by the
gateway from `.zaytra/build/`. The deployment generator, when run in a customer project, must start
the platform, gateway, and migration processes from the paths of the installed `zaytra` and
`@zaytra/cli` packages and take the container launcher from the CLI package, without requiring the
framework sources.

#### SC-dp8a — An image from the environment configuration

A developer runs `zaytra build --image --config zaytra.stage.yml`. The image is built with a
supergraph that includes only the services and Apps enabled in `zaytra.stage.yml`, and the image
processes start from `node_modules/zaytra`.

#### SC-dp8b — Deployment bundle of a customer project

An operator runs `zaytra deploy generate` in a customer project. The stack files start bootstrap
from `node_modules/zaytra/dist` and migrations from `node_modules/@zaytra/cli`, the gateway reads
`.zaytra/build/supergraph-admin.graphql`, and the launcher in the bundle is taken from the installed
CLI.
