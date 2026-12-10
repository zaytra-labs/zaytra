---
"zaytra": minor
---

The package delivers the platform specs in `dist/specs/`: the spec rules and schema, every canonical
spec of the platform and the platform documents marked `distribution: public`. `zaytra specs sync`
writes them into a customer project. Links to platform documents that are not delivered are removed
from the delivered copies, so every link resolves inside `specs/system/`.
