---
"zaytra": patch
---

Audit accepts envelopes whose aggregate, operation targets and application subjects have Global ID
types of Apps and project services, and envelopes without operations. `aggregateMutationAudit()`
validates the envelope with the schema Audit applies and throws on an invalid one, so a mutation no
longer reports success while Audit rejects its event later. `isGlobalIdType()` from `zaytra/graphql`
tells whether a type is a platform type or was registered in the process.

A service declares its Global ID types in `contributions.globalIdTypes`; every runtime registers
them before modules load, so Audit in another runtime reads the history of their aggregates.

An identity type that is not a registered Global ID type is rejected by the builder and by Audit, so
a misspelled type cannot be stored and break reading the history.

Two services that declare the same Global ID type stop the runtime at startup, and an invalid or
taken code names the service. The audit history stays readable when a type is no longer registered:
it returns the stored ID as it is instead of failing the whole page.

The producer rejects a `VISIBLE` audit value of `undefined` before JSON serialization drops the
field. An explicit `null` survives delivery.
