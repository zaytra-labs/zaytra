#!/usr/bin/env node
/**
 * `zaytra`: the project CLI command of the `zaytra` package, so that `npx zaytra create <dir>` works
 * outside a project. The command delegates to `@zaytra/cli` in the same process. The CLI of the
 * current project is preferred, so the command runs the same code as the `zaytra` bin of
 * `@zaytra/cli` when a project installs both packages and either one owns `node_modules/.bin/zaytra`.
 * Outside a project the CLI is the `@zaytra/cli` dependency of this package. The path of this package's
 * manifest is passed in `ZAYTRA_PACKAGE_JSON`, so `zaytra create` writes the `zaytra` version that was run.
 */
import { fileURLToPath } from "node:url";
import { resolveCliEntry } from "./cli-entry.js";

process.env.ZAYTRA_PACKAGE_JSON = fileURLToPath(new URL("../../package.json", import.meta.url));
const entry = resolveCliEntry(process.cwd(), import.meta.url);
await import(entry.href);
