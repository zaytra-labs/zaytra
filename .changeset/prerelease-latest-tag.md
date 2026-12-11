---
"zaytra": patch
"@zaytra/cli": patch
---

Releases move the `latest` dist-tag to a new prerelease while the package has no stable version, so
`npx zaytra create` and `npm install zaytra` install the current beta instead of the first one.
