---
"zaytra": patch
---

`zaytra` is versioned independently of `@zaytra/cli` and depends on the exact CLI version it works
with. The `zaytra` bin tells the CLI which `zaytra` manifest it runs from, so `npx zaytra create`
writes that version.
