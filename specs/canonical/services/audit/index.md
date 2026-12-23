---
id: "a6f2"
type: service
title: Audit service specification
service: audit
owners:
  - audit
implementation:
  - services/audit/src/audit.module.ts
includes:
  - spec: "hu8r"
    ref: "[[specs/canonical/services/audit/contract-security-history]]"
  - spec: "pa6x"
    ref: "[[specs/canonical/services/audit/contract-platform-audit]]"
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
