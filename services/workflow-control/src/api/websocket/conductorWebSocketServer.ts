import fastify, { type FastifyInstance } from "fastify";
import type { ConductorWebSocketHandlers } from "./conductorWebSocketApi.js";
import { registerConductorWebSocketApi } from "./conductorWebSocketApi.js";

export interface ConductorWebSocketServerOptions {
  readonly port: number;
  readonly handlers: ConductorWebSocketHandlers;
  readonly logLevel?: string;
  readonly configure?: (app: FastifyInstance) => void;
  readonly ready?: () => boolean;
}

/** Start the dedicated internal listener used by DBOS SDK executors. */
export async function startConductorWebSocketServer(
  options: ConductorWebSocketServerOptions,
): Promise<FastifyInstance> {
  const app = fastify({
    disableRequestLogging: true,
    logger: { level: options.logLevel ?? "info" },
  });
  const api = registerConductorWebSocketApi(app, options.handlers);

  app.get("/healthz", async () => ({ status: "ok", service: "workflow-control" }));
  app.get("/readyz", async (_request, reply) =>
    reply.code(options.ready?.() === false ? 503 : 200).send({ ready: options.ready?.() ?? true }),
  );
  options.configure?.(app);
  app.addHook("onClose", async () => api.close());
  await app.listen({ port: options.port, host: "0.0.0.0" });
  return app;
}
