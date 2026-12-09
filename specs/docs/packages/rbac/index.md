---
tags:
  - package
  - rbac
  - authorization
related:
  - specs/docs/packages/service-runtime/decorators
  - specs/docs/architecture/multi-tenancy
---

# RBAC

Zaytra uses Casbin for role-based access control. Permission checks are performed at the service
boundary, taking into account the organization, project, resource, and current user.

## Rules

- Authorization does not replace tenant isolation: both checks must be performed.
- A resolver passes the operation to an authorizable script or service layer.
- Permission and resource domains use stable identifiers.
- A missing permission returns a safe domain error without revealing another tenant's resource.
- System and custom roles follow the documented hierarchy and owner constraints.

## Related documents

- [[specs/docs/packages/service-runtime/decorators|Authorization decorators]]
- [[specs/docs/packages/service-runtime/errors|Authorization errors]]
- [[specs/docs/architecture/multi-tenancy|Multi-tenancy]]
