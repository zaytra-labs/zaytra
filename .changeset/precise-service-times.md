---
"zaytra": minor
"@zaytra/cli": minor
---

### Breaking changes

Service and App database results now preserve PostgreSQL microseconds as strings, including
timestamp arrays and workflow transactions. GraphQL `DateTime` returns UTC with six fractional
digits and requires an explicit offset on input. Resolvers returning a JavaScript `Date` fail
validation. Date-only and local timestamp filters now use `CalendarDate` and `LocalDateTime`.

### Fixed

Media can recover an expired deletion after workflow history is removed. Every storage retry checks
the current claim. A file stays protected from restore while the storage outcome is uncertain. App
schedules retain their generation across database time zone changes.

### Upgrade notes

Upgrade both packages together. Use the temporal builders and parameter helpers from
`zaytra/drizzle`. Pass row types to `AppQueryClient.query` when using a host transaction. Update App
row types and clients that expect three fractional digits. Run `npx zaytra codegen`,
`npx zaytra build` and `npx zaytra schema build`, then regenerate clients and restart pagination.
Apply `npx zaytra db migrate` before starting Media workers. Roll out the gateway, services, Apps
and workers together. No timestamp backfill is required.
