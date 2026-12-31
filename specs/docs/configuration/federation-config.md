---
tags:
  - architecture
  - configuration
  - graphql
related:
  - specs/docs/architecture/overview
  - specs/docs/configuration/bootstrap-config
---

# Federation configuration

## Federation

A GraphQL Federation gateway based on Hive Gateway. It merges the subgraph schemas of the services
into a single supergraph API.

The platform provides one gateway — **Admin** (port 4001) with the management API. The gateway
configuration is in `infra/federation/gateway-admin.config.ts`. In the monorepo, `yarn zaytra build`
and `yarn zaytra gateway` compile it with esbuild into
`infra/federation/dist/gateway-admin.config.js`, and `hive-gateway` from the dependencies is started
with this JS config via the `-c` argument. The `zaytra` package ships the same config in
`dist/gateway/gateway-admin.config.js`; in a customer project, `zaytra gateway` runs it with
`hive-gateway` from the package.

## Service and App subgraph

Every service and App that has a `src/api/graphql-admin/schema/` directory has a subgraph. There is
no separate configuration. The shared SDL is always added to the unit SDL:
`packages/graphql-admin-foundation/graphql/foundation.graphql` and
`packages/reference-data/graphql/*.graphql` (in a customer project — `dist/graphql/*.graphql` of the
`zaytra` package). The subgraph name is `<service>-admin` or `apps-<code>-admin`, where the App code
is the name of its directory in `apps/`.

## Port configuration

Ports are defined in `zaytra.yml` in each service's section:

```yaml
services:
  media:
    ports:
      admin_graphql: 10001
```

The gateway uses these ports to route requests to subgraphs.

## How it works

The schema is built with a single command, `yarn zaytra schema build [-c <config>]`, without Mesh
configuration files:

1. reads `zaytra.yml` (or the file from `--config`) to get the ports and the enabled services and
   Apps;
2. takes the platform subgraphs from the `zaytra` package manifest (for a customer) and the project
   unit subgraphs from the `src/api/graphql-admin/schema/` directories; the shared SDL is added to
   the unit SDL;
3. writes Apollo Federation subgraph schemas to `.zaytra/build/schema/<subgraph>.graphql`;
4. Mesh Compose merges the enabled subgraphs into `.zaytra/build/supergraph-admin.graphql`; endpoint
   URLs are built from the ports. An App takes part only if the `apps` service and the
   `services.apps.applications.<code>` entry are enabled.

In the monorepo with the default configuration, the supergraph is additionally copied to
`infra/federation/supergraph-admin.graphql`: this snapshot is stored in git, and Admin codegen and
the CI check work from it.

**Service runtime**: the build copies the unit SDL to `dist/schema/` and the shared SDL to
`dist/schema/__shared__/`; the subgraph server loads the whole directory via `loadSubgraphTypeDefs`
from `@zaytra/graphql-admin-foundation`. Apps get the shared SDL the same way, from
`dist/schema/__shared__/` next to the App entry.

The Admin gateway sends the client bearer and the requested organization and project to IAM.
Subgraphs receive a signed context bound to the request ID. The gateway strips the client bearer
before dispatching the operation.

## Admin transport

Admin sends GraphQL queries and mutations over HTTP. The gateway resolves the access context for
each request and signs it for the subgraphs. For URL uploads, Admin reads the current job through
`Query.fileUploadFromUrlJob(id)` until the job completes. Each request can reach any replica.

## Adding a new subgraph

1. create `src/api/graphql-admin/schema/*.graphql` in the service or App;
2. add the ports to the service configuration in `zaytra.yml`;
3. run `yarn zaytra codegen` and `yarn zaytra schema build`.

## Files

- `.zaytra/build/schema/` — exported subgraph schemas (generated);
- `.zaytra/build/supergraph-admin.graphql` — the composed admin schema (generated);
- `infra/federation/supergraph-admin.graphql` — the monorepo schema snapshot for Admin and CI.

## See also

- [[specs/docs/configuration/bootstrap-config]] — Service orchestrator
- [[specs/docs/architecture/overview]] — Technology stack
