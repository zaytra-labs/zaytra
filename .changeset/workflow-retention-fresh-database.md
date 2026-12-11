---
"zaytra": patch
---

Workflow history retention waits for DBOS to create its system schema: the first start on a fresh
database no longer logs `relation "dbos.history_gc_state" does not exist`.
