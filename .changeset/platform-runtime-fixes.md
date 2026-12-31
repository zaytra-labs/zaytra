---
"zaytra": patch
---

### Changed

The cache library is available as a standalone workspace for source builds only.

### Improved

Short workflow calls such as organization and project creation return sooner. The client checks for
results more often during the first second of an active wait, then resumes normal polling.

### Fixed

- The backend starts and reuses the configured workflow transaction pool when npm installs separate
  copies of the PostgreSQL driver for the platform and the DBOS adapter.
- IAM stops retrying a deadlocked write. Replaying a PostgreSQL commit failure preserves the driver
  code without storing the failed statement or driver details in workflow history.
- When Sentry is enabled, an error that escapes a workflow body is reported once. Recoverable step
  failures stay out of the error feed.
- The platform and gateway now install compatible OpenTelemetry dependencies alongside Sentry. This
  fixes invalid peer dependencies when generating a bill of materials with npm.

### Upgrade notes

To avoid retaining an incompatible OpenTelemetry exporter with npm, remove the previous platform and
CLI entries from the manifest and lockfile before installing the new beta packages.
