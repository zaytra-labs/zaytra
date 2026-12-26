---
"zaytra": patch
"@zaytra/cli": patch
---

- Run `npx zaytra env init` after cloning a project to create missing local development keys.
- Build and dev commands identify conflicting workflow classes and invalid queue partitions.
  Workflow admission errors include the reason across runtimes, and invitations explain the verified
  email requirement.
- Admin modules can check user permissions with `usePermission`. Confirmation dialogs keep module
  translations, and explicit root navigation links match only the module home page.
