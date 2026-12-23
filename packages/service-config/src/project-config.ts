import { z } from "zod";
import { buildDbUrl } from "./helpers.js";
import { DbConfigSchema } from "./schema.js";
import { PLACEHOLDER_PATTERN } from "./yaml.js";

type Environment = Record<string, string | undefined>;

export function substituteEnvVars(value: unknown, env: Environment): unknown {
  if (typeof value === "string") {
    return value.replace(PLACEHOLDER_PATTERN, (placeholder, expression: string) => {
      const delimiter = expression.indexOf(":-");
      if (delimiter < 0) {
        return env[expression] ?? placeholder;
      }
      return env[expression.slice(0, delimiter)] || expression.slice(delimiter + 2);
    });
  }
  if (Array.isArray(value)) {
    return value.map((item) => substituteEnvVars(item, env));
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, substituteEnvVars(item, env)]),
    );
  }
  return value;
}

const ConnectionSchema = DbConfigSchema.extend({
  sslmode: z.string().optional(),
  channel_binding: z.string().optional(),
});

/** Migrations and workflow state use their own schemas on the same connection. */
export function databaseConnectionUrl(database: unknown): string {
  const config = ConnectionSchema.parse(database);
  const url = new URL(buildDbUrl({ ...config, schema: null }));
  if (config.sslmode) {
    url.searchParams.set("sslmode", config.sslmode);
  }
  if (config.channel_binding) {
    url.searchParams.set("channel_binding", config.channel_binding);
  }
  return url.toString();
}

/** Resolve the direct workflow connection after environment substitution. */
export function withWorkflowDatabase(source: unknown, env: Environment): unknown {
  const config = source as {
    workflows?: { dbos_database_url?: string | null };
    shared?: { db?: { default?: unknown }; database?: { default?: unknown } };
  } | null;
  const workflows = config?.workflows;
  // An empty YAML field parses as null, while an empty environment fallback yields "".
  if (workflows && (workflows.dbos_database_url == null || workflows.dbos_database_url === "")) {
    if (env.DBOS_DATABASE_URL) {
      return {
        ...config,
        workflows: { ...workflows, dbos_database_url: env.DBOS_DATABASE_URL },
      };
    }
    const database = config.shared?.db?.default ?? config.shared?.database?.default;
    if (!database) {
      throw new Error("Provide shared.db.default or workflows.dbos_database_url");
    }
    return {
      ...config,
      workflows: { ...workflows, dbos_database_url: databaseConnectionUrl(database) },
    };
  }
  return config;
}
