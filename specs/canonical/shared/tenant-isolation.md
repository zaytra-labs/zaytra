---
id: "t9b6"
type: shared
title: Tenant isolation
status: draft
owners:
  - service-runtime
tags:
  - tenancy
  - authorization
  - shared
---

## Requirements

### BR-k3q6 — Resources of another tenant are not disclosed

An operation that receives the identifier of a tenant-scoped resource resolves and authorizes it
within the current organization and project. A resource of another tenant is neither disclosed nor
modified.

#### SC-p6r3 — Resource of another project

A caller's attempt to read or modify a resource of another organization or project does not disclose
the resource and does not create canonical state or an external side effect.
