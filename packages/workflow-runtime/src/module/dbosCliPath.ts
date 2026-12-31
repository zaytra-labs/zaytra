import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);

export function dbosCliPath(): string {
  return join(dirname(require.resolve("@dbos-inc/dbos-sdk")), "cli", "cli.js");
}
