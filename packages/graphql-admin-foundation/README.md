# @zaytra/graphql-admin-foundation

Shared GraphQL foundation for Zaytra Admin API subgraphs.

The package owns definitions that must remain identical wherever they are used:

- common custom scalars;
- Relay Node, Connection, and PageInfo;
- DisplayableError.

LocaleCode remains owned by @zaytra/reference-data.

Admin pagination currently uses opaque String cursors because the existing Admin subgraphs already
compose PageInfo.startCursor and endCursor as String. Introducing a distinct Cursor scalar requires
a coordinated platform-wide schema migration.

Consumers add these schema sources:

    packages/graphql-admin-foundation/graphql/foundation.graphql
    packages/reference-data/graphql/shared-locale.graphql

The consuming subgraph must import Federation directives, including @shareable, through its own
federation.graphql.
