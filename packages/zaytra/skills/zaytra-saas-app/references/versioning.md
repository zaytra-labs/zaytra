# Skills and framework versions

These skills ship inside the `zaytra` package, in `dist/skills/`. `zaytra skills sync` writes them
into the project as `.claude/skills/zaytra-*`; `zaytra create` and the `postinstall` script
(`zaytra setup`) run it, so after every install or upgrade the project has the skills of its
installed `zaytra`. The folders are managed: do not edit them, and do not commit them (they are in
`.gitignore`).

## Read the installed version

```bash
node -p "require('zaytra/package.json').version"
node -p "require('@zaytra/cli/package.json').version"
```

## When a detail does not match

A skill names the version it was last verified on end to end. Treat every version-specific detail
(command flags, generated file names, error texts, workarounds in `known-issues.md`) as a hypothesis
when the installed version is newer: check it against `AGENTS.md`, `specs/AGENTS.md`,
`specs/system/` and the types in `node_modules/zaytra/dist/` before relying on it.

If `.claude/skills/zaytra-*` is missing or older than the installed `zaytra`, run
`npx zaytra skills sync`. When another copy of these skills is loaded (for example a personal or
plugin copy), follow the project copy: it always matches the installed version.

## What always wins over a skill

- `AGENTS.md`, `CLAUDE.md` and `specs/AGENTS.md` of the project.
- The platform specs in `specs/system/canonical/` and the public docs in `specs/system/docs/`.
- The type declarations of the installed `zaytra` package.

When a skill disagrees with them, follow them and report the difference as a skills defect.
