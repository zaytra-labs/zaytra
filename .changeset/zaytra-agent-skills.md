---
"zaytra": minor
"@zaytra/cli": minor
---

### Added

The `zaytra` package delivers agent skills for coding agents in `dist/skills/`: `zaytra-saas-app`,
`zaytra-service`, `zaytra-admin-module`, `zaytra-public-http`, `zaytra-notifications` and
`zaytra-smoke-testing`. The new `zaytra skills sync` command writes them into `.claude/skills/` of a
customer project and records what it wrote in `.claude/skills/.zaytra-skills.json`. It replaces or
removes only recorded files, so the project's own skills are never changed; a project file at a
delivered path is kept and reported as a conflict. The `postinstall` script (`zaytra setup`) runs
it, so every install or upgrade, including the one in `zaytra create`, brings the skills of the
installed version.

### Upgrade notes

Add `.claude/skills/zaytra-*/` and `.claude/skills/.zaytra-skills.json` to `.gitignore` and run
`npm install` (or `npx zaytra skills sync`) to get the skills in an existing project.
