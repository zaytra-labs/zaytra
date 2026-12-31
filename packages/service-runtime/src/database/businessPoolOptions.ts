import { temporalDecoder } from "@zaytra/drizzle-query";
import { guardTransactionCommit } from "@zaytra/workflow-runtime";
import { Client, types, type CustomTypesConfig, type PoolConfig, type QueryConfig } from "pg";

function withTemporalTypes(fallback: CustomTypesConfig): CustomTypesConfig {
  return {
    getTypeParser(oid, format) {
      if (!format || format === "text") {
        const decoder = temporalDecoder(oid);
        if (decoder) {
          return decoder;
        }
      }
      return fallback.getTypeParser(oid, format);
    },
  };
}

/**
 * Apply before the first checkout. Drizzle supplies a parser registry on each
 * query, bypassing pool-level parsers even for raw execute() and transactions.
 * Compose that registry locally so pg decodes by OID before mapping rows.
 */
class BusinessClient extends Client {
  override query: Client["query"] = ((config: string | QueryConfig, ...args: unknown[]) => {
    const statement =
      typeof config === "object" && config?.types && !("submit" in config)
        ? { ...config, types: withTemporalTypes(config.types) }
        : config;
    const result = Reflect.apply(super.query, this, [statement, ...args]);
    // Drizzle issues COMMIT after the transactional step callback has returned.
    if (
      typeof statement === "object" &&
      statement?.text === "commit" &&
      result instanceof Promise
    ) {
      return guardTransactionCommit(result);
    }
    return result;
  }) as Client["query"];
}

export const businessPoolOptions = {
  Client: BusinessClient as typeof Client,
  options: "-c timezone=UTC -c datestyle=ISO,MDY",
  types: withTemporalTypes(types),
} satisfies PoolConfig;
