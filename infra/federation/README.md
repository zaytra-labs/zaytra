# Federation

GraphQL Federation gateway on [Hive Gateway](https://the-guild.dev/graphql/hive/docs/gateway).

## Structure

```
federation/
├── gateway-admin.config.ts    # gateway configuration (compiled to dist/gateway-admin.config.js)
└── supergraph-admin.graphql   # monorepo supergraph in git; admin shell types are generated from it
```

## Commands

```bash
# Export subgraph SDL to .zaytra/build/schema/ and compose the supergraph into
# .zaytra/build/supergraph-admin.graphql (copy: infra/federation/supergraph-admin.graphql)
yarn zaytra schema build

# Run the gateway
yarn zaytra gateway
```

## New subgraph

A service or App gets a subgraph when it has a `src/api/graphql-admin/schema/` directory. Shared SDL
(`packages/graphql-admin-foundation/graphql/foundation.graphql` and
`packages/reference-data/graphql/*.graphql`) is included automatically. The endpoint is taken from
the ports in `zaytra.yml` (or the file from `--config`); the subgraph name is `<service>-admin` or
`apps-<code>-admin`. Subgraph discovery and composition live in the CLI
(`packages/cli/src/scripts/schema.ts`).
