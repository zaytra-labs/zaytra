---
"zaytra": patch
"@zaytra/cli": patch
---

### Security

The CLI uses Rspack's built-in Module Federation plugin and the Admin shell loads the runtime
directly. This removes the unused declaration plugin that pinned `ws` to 8.23.1. Existing project
modules keep the same manifest and shared library contract.
