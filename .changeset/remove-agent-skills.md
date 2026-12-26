---
"zaytra": minor
"@zaytra/cli": minor
---

### Removed

The `zaytra` package no longer delivers agent skills, and the `zaytra skills sync` command is
removed. Installing dependencies writes nothing to `.claude/skills/`, and `zaytra create` no longer
mentions skills in `AGENTS.md` or `.gitignore`.

### Upgrade notes

Remove `zaytra skills sync` from your scripts. Skills written by an earlier version stay in the
project and are no longer updated. Delete the files listed in `.claude/skills/.zaytra-skills.json`
and the record itself, then remove both `.claude/skills/` entries from `.gitignore` and the "Agent
skills" section from `AGENTS.md`.
