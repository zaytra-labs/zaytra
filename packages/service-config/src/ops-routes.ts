import { readFileSync } from "node:fs";
import { z } from "zod";

/** Written by `zaytra schema` next to `supergraph-ops.graphql` in the build directory. */
export const OPS_ROUTES_FILE = "ops-routes.json";

/**
 * The owning service of every Ops root: `Query.<field>` or `Mutation.<field>` to the private
 * `/internal/ops/graphql` endpoint of that service. Only a trusted Ops gateway reads it.
 */
export const OpsRoutesSchema = z.record(
  z.string().regex(/^(Query|Mutation)\.[_A-Za-z][_0-9A-Za-z]*$/),
  z
    .object({
      service: z.string().regex(/^[a-z][a-z0-9-]*$/),
      endpoint: z
        .string()
        .url()
        .refine((value) => {
          const url = new URL(value);
          return (
            /^https?:$/.test(url.protocol) &&
            url.pathname === "/internal/ops/graphql" &&
            !url.search &&
            !url.hash &&
            !url.username &&
            !url.password
          );
        }, "An Ops route must point to /internal/ops/graphql without credentials or query"),
    })
    .strict(),
);

export type OpsRoutes = z.infer<typeof OpsRoutesSchema>;

export function readOpsRoutes(file: string): OpsRoutes {
  return OpsRoutesSchema.parse(JSON.parse(readFileSync(file, "utf8")));
}
