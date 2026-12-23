---
id: "r4gt"
type: contract
title: Report export
service: reports
parent: "[[specs/canonical/services/reports/index]]"
owners:
  - reports
implementation:
  - services/reports/src/export.ts
  - services/reports/migrations/domains/0000_reports/0000_reports__exports.sql
  - services/reports/src/actions/PolicyActions.ts
  - services/reports/src/api/graphql-admin/resolvers.ts
  - services/reports/src/api/graphql-admin/schema/reports.graphql
  - services/reports/src/service.ts
  - services/reports/src/workflows/ExportReportWorkflow.ts
---

## Requirements

### BR-r4gt — Organization report access

The service must require organization write access for reports and an enabled `reports.exports` gate
for a new export. It must bind each committed report to the organization, user and command key. The
operation must work without a selected project.

#### SC-r4gt — Access changes between two exports

An authorized owner exports a report while the gate is enabled. After the gate is disabled, a retry
with the original key returns the saved report. A new key fails with `FEATURE_DISABLED`. A member
without permission cannot export even when the gate is enabled.
