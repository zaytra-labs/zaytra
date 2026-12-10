---
"zaytra": patch
---

The admin gateway starts with project services built on `defineService`: it reads RBAC contributions
from the generated declaration and from an explicit `defineService` export, not only from the Nest
`runtimeDeclaration`.
