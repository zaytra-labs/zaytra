---
id: "a6f2"
type: service
title: Audit service specification
status: draft
service: audit
owners:
  - audit
implementation:
  - services/audit/src/audit.module.ts
includes:
  - spec: "k9p4"
    ref: "[[specs/canonical/services/audit/ingestion]]"
  - spec: "v2r8"
    ref: "[[specs/canonical/services/audit/query]]"
  - spec: "c7m4"
    ref: "[[specs/canonical/services/audit/admin-comments]]"
tags:
  - audit
  - events
  - admin
---
