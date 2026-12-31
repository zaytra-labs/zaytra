import { timestampFields } from "@zaytra/graphql-admin-foundation";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import {
  getServiceConfig,
  serviceHasRole,
  limitCatalog,
  LimitsService,
} from "@zaytra/service-config";
import { getServiceAssetsDir } from "@zaytra/service-config/platform";
import { buildAdminContextMiddleware, type AdminContextClaims } from "@zaytra/request-context";
import { buildSubgraphSchema } from "@apollo/subgraph";
import fastify, { type FastifyInstance } from "fastify";
import { parse } from "graphql";
import { registerEndpoint } from "./api/endpoint.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Kernel } from "./kernel/Kernel.js";
import { reconcile } from "./actions.js";
import { ops } from "./api/graphql-ops/resolvers.js";
@Injectable()
export class OperationsNestService {
  private servers: FastifyInstance[] = [];
  constructor(@Inject(Kernel) readonly kernel: Kernel) {}
  @Cron("*/15 * * * * *")
  async tick() {
    if (!serviceHasRole("operations", "scheduler")) {
      return;
    }
    try {
      await reconcile(this.kernel.broker, String(Math.floor(Date.now() / 15000)));
    } catch {
      Logger.warn("Policy refresh unavailable");
    }
  }
  async onModuleInit() {
    if (!serviceHasRole("operations", "api")) {
      return;
    }
    await this.kernel.initialize();
    const ports = getServiceConfig("operations").service.ports!;
    for (const isOps of [false, true]) {
      const app = fastify({ bodyLimit: 65536, logger: false });
      const typeDefs = parse(
        readFileSync(
          join(
            getServiceAssetsDir("operations"),
            isOps ? "schema-ops" : "schema",
            "limits.graphql",
          ),
          "utf8",
        ),
      );
      const resolvers = isOps
        ? ops(this.kernel)
        : {
            Capacity: timestampFields("observedAt"),
            Query: {
              organizationCapacity: async (_: unknown, __: unknown, claims: AdminContextClaims) => {
                if (!claims.organizationId) {
                  throw Error("FORBIDDEN");
                }
                const { services } = await this.kernel.state(claims.organizationId);
                return services.flatMap((s) => {
                  const evaluator = new LimitsService(s.desired.service);
                  return limitCatalog()
                    .filter(
                      (d) => d.scope !== "instance" && d.key.startsWith(s.desired.service + "."),
                    )
                    .map((d) => {
                      const target =
                        d.scope === "project" ? claims.project?.id : claims.organizationId;
                      const o = s.observations.find(
                        (row) => row.key === d.key && row.target === target,
                      );
                      const unavailable =
                        s.unavailableKeys.includes(d.key) ||
                        (d.scope === "project" &&
                          !!target &&
                          s.unavailableKeys.includes(d.key + ":" + target));
                      const term = unavailable
                        ? null
                        : evaluator.evaluate(
                            s.effective ?? undefined,
                            d.key,
                            claims.project?.id ?? undefined,
                          );
                      return {
                        ...o,
                        key: d.key,
                        kind: d.kind,
                        available: !!term && (o?.available ?? (!s.error && d.kind !== "GAUGE")),
                        stale: !term || (o?.stale ?? (!!s.error || !!s.lag || d.kind === "GAUGE")),
                        mode: term?.kind !== "GATE" ? term?.mode : null,
                        limit: term?.kind !== "GATE" ? term?.value : null,
                        enabled: term?.kind === "GATE" ? term.value : null,
                      };
                    });
                });
              },
            },
          };
      const schema = buildSubgraphSchema([{ typeDefs, resolvers: resolvers as never }]);
      if (!isOps) {
        app.addHook(
          "preHandler",
          buildAdminContextMiddleware(undefined, {
            serviceName: "OPERATIONS",
            requireProject: false,
            requireAuth: true,
          }),
        );
      }
      registerEndpoint(app, schema, this.kernel.broker, isOps);
      await app.listen({
        host: "0.0.0.0",
        port: isOps ? ports.ops_graphql! : ports.admin_graphql!,
      });
      this.servers.push(app);
    }
  }
  async onModuleDestroy() {
    await Promise.all(this.servers.map((app) => app.close()));
  }
}
