import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyError, FastifyInstance } from "fastify";
import { Logger } from "@nestjs/common";
import type { Repository } from "../../repositories/Repository.js";
import type { ConductorControlPlane } from "../websocket/conductorControlPlane.js";
import { conductorMessageTypes } from "../websocket/conductorWebSocketProtocol.js";
import { readCommands, validateCommand } from "../websocket/protocolValidation.js";
import { uuidV7 } from "../websocket/uuidV7.js";
import { ControlError } from "../../control/errors.js";

const uuid = { type: "string", format: "uuid" };
const applicationParams = {
  type: "object",
  required: ["applicationId"],
  properties: { applicationId: uuid },
};
const prefix = "/control/v1";
const logger = new Logger("WorkflowControlApi");

/** Deployment operator API. Its credential never authenticates a DBOS executor or tenant user. */
export function registerControlApi(
  app: FastifyInstance,
  repository: Repository,
  plane: ConductorControlPlane,
  apiKey: string,
) {
  if (apiKey.length < 32)
    throw new Error("WORKFLOW_CONTROL_API_KEY must contain at least 32 characters");
  const expected = createHash("sha256").update(`Bearer ${apiKey}`).digest();
  app.register(
    async (api) => {
      api.addHook("onRequest", async (request, reply) => {
        const supplied = createHash("sha256")
          .update(request.headers.authorization ?? "")
          .digest();
        if (!timingSafeEqual(supplied, expected))
          return reply.code(401).send({ code: "UNAUTHORIZED" });
        if (!plane.ready) return reply.code(503).send({ code: "CONTROL_PLANE_UNAVAILABLE" });
      });
      api.setErrorHandler<FastifyError>((error, request, reply) => {
        const status =
          error instanceof ControlError ? error.statusCode : error.validation ? 400 : 500;
        const fields = {
          error,
          method: request.method,
          route: request.routeOptions.url,
          status_code: status,
        };
        if (status >= 500) logger.error(fields, "HTTP handler failed");
        else logger.warn(fields, "HTTP handler failed");
        reply.code(status).send({
          code:
            error instanceof ControlError
              ? error.code
              : error.validation
                ? "INVALID_INPUT"
                : "INTERNAL_ERROR",
        });
      });
      api.get("/protocol", async () => ({
        sdkVersion: "4.27.6",
        commands: conductorMessageTypes.map((type) => ({ type, read: readCommands.has(type) })),
      }));
      api.get("/applications", async () => repository.applications.list({ limit: 200 }));
      api.post<{
        Body: {
          name: string;
          environment: string;
          databaseRef: string;
          systemSchema?: string;
          executorTimeoutSeconds?: number;
        };
      }>(
        "/applications",
        {
          schema: {
            body: {
              type: "object",
              additionalProperties: false,
              required: ["name", "environment", "databaseRef"],
              properties: {
                name: { type: "string", minLength: 1, maxLength: 256, pattern: "^[a-zA-Z0-9_-]+$" },
                environment: { type: "string", minLength: 1 },
                databaseRef: { type: "string", minLength: 1 },
                systemSchema: { type: "string", minLength: 1 },
                executorTimeoutSeconds: { type: "integer", minimum: 40, maximum: 86400 },
              },
            },
          },
        },
        async (request, reply) => {
          const application = await repository.applications.register({
            id: uuidV7(),
            ...request.body,
            systemSchema: request.body.systemSchema ?? "dbos",
            enabled: true,
            executorTimeoutSeconds: request.body.executorTimeoutSeconds ?? 60,
          });
          return reply
            .code(201)
            .send({ application, credential: await plane.issueCredential(application.id) });
        },
      );
      api.register(
        async (scoped) => {
          scoped.addHook<{ Params: { applicationId: string } }>("preHandler", async (request) => {
            if (!(await repository.applications.findById(request.params.applicationId)))
              throw new ControlError("APPLICATION_NOT_FOUND", 404);
          });
          scoped.get<{ Params: { applicationId: string } }>(
            "/",
            { schema: { params: applicationParams } },
            async (request) => repository.applications.findById(request.params.applicationId),
          );
          scoped.patch<{
            Params: { applicationId: string };
            Body: { enabled?: boolean; executorTimeoutSeconds?: number };
          }>(
            "/",
            {
              schema: {
                params: applicationParams,
                body: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    enabled: { type: "boolean" },
                    executorTimeoutSeconds: { type: "integer", minimum: 40, maximum: 86400 },
                  },
                },
              },
            },
            async (request) =>
              repository.applications.updateSettings(request.params.applicationId, request.body),
          );
          scoped.get<{ Params: { applicationId: string } }>(
            "/credentials",
            { schema: { params: applicationParams } },
            async (request) => repository.control.credentials(request.params.applicationId),
          );
          scoped.post<{ Params: { applicationId: string } }>(
            "/credentials",
            { schema: { params: applicationParams } },
            async (request) => plane.issueCredential(request.params.applicationId),
          );
          scoped.delete<{ Params: { applicationId: string; credentialId: string } }>(
            "/credentials/:credentialId",
            {
              schema: {
                params: {
                  ...applicationParams,
                  required: ["applicationId", "credentialId"],
                  properties: { applicationId: uuid, credentialId: uuid },
                },
              },
            },
            async (request, reply) => {
              await repository.control.revoke(
                request.params.applicationId,
                request.params.credentialId,
              );
              return reply.code(204).send();
            },
          );
          scoped.get<{ Params: { applicationId: string }; Querystring: { after?: string } }>(
            "/executors",
            {
              schema: {
                params: applicationParams,
                querystring: { type: "object", properties: { after: uuid } },
              },
            },
            async (request) =>
              repository.executors.list(request.params.applicationId, {
                limit: 200,
                after: request.query.after,
              }),
          );
          scoped.post<{
            Params: { applicationId: string };
            Body: { command: unknown; applicationVersion?: string };
          }>(
            "/commands",
            {
              schema: {
                params: applicationParams,
                body: {
                  type: "object",
                  additionalProperties: false,
                  required: ["command"],
                  properties: {
                    command: { type: "object" },
                    applicationVersion: { type: "string", minLength: 1 },
                  },
                },
              },
            },
            async (request) => {
              const { command, applicationVersion } = request.body;
              try {
                validateCommand(command);
              } catch {
                throw new ControlError("INVALID_COMMAND");
              }
              return plane.router.request(request.params.applicationId, command, {
                actor: "deployment-operator",
                version: applicationVersion,
              });
            },
          );
          scoped.get<{ Params: { applicationId: string }; Querystring: { after?: string } }>(
            "/audit",
            {
              schema: {
                params: applicationParams,
                querystring: { type: "object", properties: { after: uuid } },
              },
            },
            async (request) =>
              repository.control.history(request.params.applicationId, request.query.after),
          );
          scoped.get<{ Params: { applicationId: string } }>(
            "/policy",
            { schema: { params: applicationParams } },
            async (request) => repository.control.policy(request.params.applicationId),
          );
          scoped.put<{
            Params: { applicationId: string };
            Body: {
              retention_seconds: number | null;
              retention_batch_size: number;
              workflow_timeout_seconds: number | null;
              interval_seconds: number;
              alert_pending_threshold: number | null;
              target_queue_depth: number | null;
              min_executors: number;
              max_executors: number;
            };
          }>(
            "/policy",
            {
              schema: {
                params: applicationParams,
                body: {
                  type: "object",
                  additionalProperties: false,
                  required: [
                    "retention_seconds",
                    "retention_batch_size",
                    "workflow_timeout_seconds",
                    "interval_seconds",
                    "alert_pending_threshold",
                    "target_queue_depth",
                    "min_executors",
                    "max_executors",
                  ],
                  properties: {
                    retention_seconds: { type: ["integer", "null"], minimum: 1 },
                    retention_batch_size: { type: "integer", minimum: 1, maximum: 10000 },
                    workflow_timeout_seconds: { type: ["integer", "null"], minimum: 1 },
                    interval_seconds: { type: "integer", minimum: 10 },
                    alert_pending_threshold: { type: ["integer", "null"], minimum: 0 },
                    target_queue_depth: { type: ["integer", "null"], minimum: 1 },
                    min_executors: { type: "integer", minimum: 0 },
                    max_executors: { type: "integer", minimum: 0 },
                  },
                },
              },
            },
            async (request) => {
              if (request.body.max_executors < request.body.min_executors)
                throw new ControlError("INVALID_POLICY");
              await repository.control.setPolicy(request.params.applicationId, request.body);
              return repository.control.policy(request.params.applicationId);
            },
          );
        },
        { prefix: "/applications/:applicationId" },
      );
      api.get("/metrics", async (_request, reply) => {
        const rows = await repository.control.metrics();
        const label = (value: string) => JSON.stringify(value);
        const lines = [
          "# HELP workflow_control_commands Number of audited requests by observed result.",
          "# TYPE workflow_control_commands gauge",
          ...rows.map(
            (row) =>
              `workflow_control_commands{application=${label(row.name)},state=${label(row.state)}} ${row.count}`,
          ),
          "# EOF",
        ];
        return reply
          .type("application/openmetrics-text; version=1.0.0; charset=utf-8")
          .send(lines.join("\n") + "\n");
      });
    },
    { prefix },
  );
}
