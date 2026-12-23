import { defineServiceOptions, service } from "zaytra/service";
import { z } from "zod";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { MockProvider } from "./provider/MockProvider.js";
import { mockHttp } from "./provider/http.js";
import { connect } from "./schedules/Reconnect.js";

export default defineServiceOptions({
  config: z.object({
    ports: z.record(z.string(), z.int().positive()),
    mockOrigin: z.url().refine((value) => {
      const url = new URL(value);
      return url.origin === value && url.protocol === "http:" && url.hostname === "127.0.0.1";
    }),
    webhookSecret: z.string().min(32),
    prices: z.record(
      z.string(),
      z.strictObject({
        profileCode: z.string().min(1),
        profileVersionId: z.uuid().optional(),
        overrides: z
          .array(
            z.strictObject({
              key: z.string(),
              term: z.strictObject({ kind: z.literal("GATE"), value: z.boolean() }),
            }),
          )
          .optional(),
      }),
    ),
  }),
  services: {
    provider: service({
      create({ db, config, environment }) {
        if (environment !== "development")
          throw Error("The in-process provider is development-only");
        return new MockProvider(db as NodePgDatabase, String(config.mockOrigin));
      },
    }),
  },
  http: {
    mock: { port: "mock", host: "127.0.0.1", roles: ["api"], logger: false, plugins: [mockHttp] },
  },
  contributions: {
    rbac: {
      resources: {
        "org.billing": { displayName: "Billing", description: "Read balances and invoices" },
      },
      roleGrants: { organization: { admin: [{ resource: "org.billing", action: "read" }] } },
      operator: {
        capabilities: ["billing.accounts:read", "billing.accounts:sync"],
        roleGrants: {
          Owner: ["billing.accounts:read", "billing.accounts:sync"],
          Admin: ["billing.accounts:read", "billing.accounts:sync"],
          Support: ["billing.accounts:read"],
        },
      },
    },
  },
  graphql: {
    admin: { requireProject: false },
    ops: {
      capabilities: {
        "Query.billingOverview": "billing.accounts:read",
        "Query.billingAccount": "billing.accounts:read",
        "Query.billingDirectory": "billing.accounts:read",
        "Mutation.billingReconcile": "billing.accounts:sync",
      },
    },
  },
  lifecycle: {
    onReady: {
      roles: ["scheduler"],
      async run({ broker, logger }) {
        try {
          await connect(broker);
        } catch {
          logger.warn("Billing API is starting. The next scheduled scan will resume.");
        }
      },
    },
  },
});
