---
"@zaytra/cli": patch
---

`zaytra db migrate` stops with a clear error on PostgreSQL older than 18, which lacks the built-in
`uuidv7()` used by platform migrations.
