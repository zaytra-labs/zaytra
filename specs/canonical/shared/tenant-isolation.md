---
id: "t9b6"
type: shared
title: Tenant isolation
status: verified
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
modified. The result must be the same for a cached and an uncached read, for a caller who names the
owner's tenant without a membership in it, and for a member of another project of the same
organization. Access that was removed must end for the same token, and a repeated command must not
return the result that it had before the removal.

#### SC-p6r3 — Resource of another project

A caller's attempt to read or modify a resource of another organization or project does not disclose
the resource and does not create canonical state or an external side effect. The attempt is repeated
after the owner has filled the cache, from a foreign organization, with the owner's tenant in the
request and from a neighbouring project. A member who is removed from the organization can no longer
read the resource with the same token. Repeating the member's accepted command is refused and leaves
the stored resource unchanged.
