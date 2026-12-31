---
"zaytra": patch
---

### Fixed

The platform and gateway now install compatible OpenTelemetry dependencies alongside Sentry. This
fixes invalid peer dependencies when generating a bill of materials with npm.

### Upgrade notes

When upgrading with npm, remove the previous platform and CLI entries from the manifest and lockfile
before installing the new beta packages. Follow the
[upgrade guide](https://github.com/zaytra-labs/zaytra/blob/main/UPGRADING.md) to avoid retaining an
incompatible exporter.
