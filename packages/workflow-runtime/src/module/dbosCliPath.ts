import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);

/**
 * DBOS CLI from the installed `@dbos-inc/dbos-sdk`. The `zaytra` package build replaces this
 * module: there the SDK is embedded in the bundle, and the CLI lives in the package's
 * `dist/dbos/cli.js`.
 */
export function dbosCliPath(): string {
  return join(dirname(require.resolve("@dbos-inc/dbos-sdk")), "cli", "cli.js");
}
