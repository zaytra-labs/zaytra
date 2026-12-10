---
"zaytra": patch
---

The admin panel renders again from the installed package: server chunks require `graphql`,
`import-in-the-middle` and `require-in-the-middle` by their package names instead of the hashed
Turbopack aliases whose `.next/node_modules` links `npm pack` dropped. The shell no longer contains
absolute paths of the build machine.
