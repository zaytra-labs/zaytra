import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";

/**
 * Loads the project's `.env` into the launcher environment, as bootstrap does with `dotenv/config`,
 * so the gateway and the admin shell see the same variables as the backend. Variables that are
 * already set win: deployments pass configuration through the environment, not a file.
 */
export function loadProjectEnv(
  directory: string = process.cwd(),
  environment: NodeJS.ProcessEnv = process.env,
): string[] {
  const file = join(directory, ".env");
  if (!existsSync(file)) {
    return [];
  }
  const loaded: string[] = [];
  for (const [name, value] of Object.entries(parseEnv(readFileSync(file, "utf8")))) {
    if (environment[name] === undefined) {
      environment[name] = value;
      loaded.push(name);
    }
  }
  return loaded;
}
