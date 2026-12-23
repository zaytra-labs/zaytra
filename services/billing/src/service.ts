import { defineServiceOptions, env, service } from "@zaytra/service-framework";
import { createBilling, billing, type Billing } from "./billing.js";
import { redeem } from "./recovery.js";
import { connect } from "./schedules/Refresh.js";
import { identity } from "./context.js";

export default defineServiceOptions({
  graphql: {
    admin: { requireProject: false, requireAuth: true },
    ops: {
      capabilities: {
        "Query.operatorBillingAccount": "billing.accounts:read",
        "Mutation.billingReconcile": "billing.accounts:sync",
      },
    },
  },
  contributions: {
    adminUi: [
      {
        module: "billing",
        extension: {
          displayName: "Billing",
          billingRecovery: { balance: "recoveryBalance", payment: "recoveryPayment" },
          slots: [
            {
              id: "plan",
              slot: "workspace.organization.tabs",
              label: "Plan & Billing",
              module: "./page",
              ownerOnly: true,
              order: 10,
            },
            {
              id: "account",
              slot: "platform.organization.tabs",
              label: "Billing",
              module: "./operator",
              requiredCapabilities: ["billing.accounts:read"],
            },
          ],
        },
      },
    ],
    rbac: {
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
  lifecycle: {
    onReady: {
      roles: ["scheduler"],
      async run({ broker, services, logger }) {
        try {
          if (!services.billing) {
            return;
          }
          await connect(broker, services.billing as Billing);
        } catch {
          logger.warn("Billing intake is starting. The next scheduled scan will resume.");
        }
      },
    },
  },
  env: {
    BILLING_API_KEY: env.secret(),
    BILLING_WEBHOOK_SECRET: env.secret(),
    BILLING_PADDLE_CLIENT_TOKEN: env.string(),
  },
  services: {
    billing: service({
      create: ({ config, env, broker }) => {
        if (config.payments === undefined) {
          return null;
        }
        const integration = createBilling(config.payments, env, (name, input) =>
          broker.call(name, input),
        );
        if (integration.config.instance !== broker.getWorkflowRegistry().instanceId) {
          throw Error("Billing instance must match workflows.instance_id");
        }
        return integration;
      },
    }),
  },
  http: {
    webhook: {
      roles: ["api"],
      port: { config: "webhook.port" },
      surface: "public",
      logger: false,
      plugins: [
        async (app, runtime) => {
          if (!runtime.services.billing) {
            return;
          }
          const b = billing(runtime);
          app.removeContentTypeParser(b.provider.webhookContentType);
          app.addContentTypeParser(
            b.provider.webhookContentType,
            { parseAs: "buffer", bodyLimit: 1024 * 1024 },
            (_req, body, done) => done(null, body),
          );
          app.get<{ Params: { token: string } }>("/billing/recovery/:token", async (req, reply) => {
            reply.header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer");
            try {
              return reply.redirect(await redeem(runtime, req.params.token));
            } catch {
              return reply.code(403).send();
            }
          });
          app.post("/billing/webhooks/" + b.config.provider, async (req, reply) => {
            const signature = req.headers[b.config.provider + "-signature"];
            if (typeof signature !== "string" || !Buffer.isBuffer(req.body)) {
              return reply.code(400).send();
            }
            let delivery;
            try {
              delivery = await b.provider.verify(req.body, signature);
            } catch {
              return reply.code(400).send();
            }
            const { event, status } = delivery;
            if (event) {
              try {
                await runtime.broker.runWorkflow(
                  "billing.receive",
                  { event, scope: b.scope },
                  identity(b.scope, "receive", event),
                );
              } catch {
                return reply.code(503).send();
              }
            }
            return reply.code(status).send();
          });
        },
      ],
    },
  },
});
