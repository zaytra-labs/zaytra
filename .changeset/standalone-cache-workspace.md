---
"zaytra": patch
---

Restore the internal cache library as an independent workspace for source builds. Platform services
continue to read directly from the database. The public `zaytra/cache` entry point remains removed.
