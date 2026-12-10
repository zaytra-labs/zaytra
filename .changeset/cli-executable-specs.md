---
"@zaytra/cli": minor
---

Executable specifications work in customer projects exactly as in the framework. The `zaytra specs`
commands are available in every project: `specs sync` writes the rules, the schema and the platform
specs of the installed `zaytra` into `specs/` (platform specs and public documentation go to the
read-only `specs/system/`), `specs validate` checks the project and platform layers, `zaytra:`
references, `implementation` paths, a composition spec for every service and App, and fails when the
managed files differ from the installed `zaytra`, `specs compose` shows platform requirements as
`zaytra:BR-<id>`, and `specs check-changes` fails when an implementation file changed without its
spec. `zaytra validate` runs the spec checks and accepts `--base`, `--staged` and
`--allow-unchanged`. `zaytra create` writes `specs/`, `AGENTS.md`, `CLAUDE.md`, the pre-commit hook
in `.githooks/` and the CI workflow running `zaytra validate` after `specs sync --system-only` and
`codegen`, and initialises git unless the directory is inside another repository. The project's
`postinstall` runs the new `zaytra setup`, which writes `specs/system/` after every installation and
activates the hook only in the project's own repository. `zaytra add service` and `zaytra add app`
write a draft composition spec.
