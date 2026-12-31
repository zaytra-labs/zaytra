import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { KernelError } from "@zaytra/service-runtime";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { httpFailures, eventLoopLag } from "./AppsHttpMetrics.js";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { createServer, type Server, type IncomingMessage, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import fastify, { type FastifyError, type FastifyInstance, type FastifyRequest } from "fastify";
import rateLimit from "@fastify/rate-limit";
import type {
  AppHostContext,
  AppExecutionContext,
  AppHttpRouteKind,
  ZaytraApp,
  ZaytraAppDefinition,
} from "@zaytra/app-sdk";
import { runtimeServerExtensions, installServerExtensions } from "@zaytra/service-runtime";
import { AppInstallationReceiverTokenStore } from "../control-plane/AppInstallationReceiverTokenStore.js";
import {
  AppInstallationUnavailableError,
  DatabaseAppInstallationContextProvider,
} from "../runtime/AppInstallationContextProvider.js";
import { AppRuntimeRegistry } from "../runtime/AppRuntimeRegistry.js";
import type { AppContextRunner } from "../runtime/AppContextRunner.js";
import { appsHttpConfiguration } from "./AppsHttpIngressConfiguration.js";
import { createClientIpResolver } from "./clientIp.js";
import { consumeRateLimit, pingUpstash, upstashRateLimitStore } from "./UpstashRateLimitStore.js";

/** Seconds until a fixed-window bucket resets, as a Retry-After value. */
const retryAfter = (ttlMs: number) => Math.max(1, Math.ceil(ttlMs / 1000));

/**
 * Budget class of a request: the App marks callback and launch routes in the route config;
 * otherwise safe methods (a user opening a page) are launches and the rest are callbacks.
 */
function routeKind(request: FastifyRequest): AppHttpRouteKind {
  const declared = request.routeOptions.config?.appHttpRoute;
  if (declared === "callback" || declared === "launch") {
    return declared;
  }
  return request.method === "GET" || request.method === "HEAD" ? "launch" : "callback";
}
const logger = new Logger("AppsHttpIngress");
/** These Fastify servers are custom (`logger: false`), so their error handlers log explicitly. */
function logHandlerFailure(error: unknown, request: FastifyRequest, status: number): void {
  const fields = {
    error,
    method: request.method,
    route: request.routeOptions.url,
    status_code: status,
  };
  if (status >= 500) {
    logger.error(fields, "HTTP handler failed");
  } else {
    logger.warn(fields, "HTTP handler failed");
  }
}
@Injectable()
export class AppsHttpIngress {
  private readonly mounts = new Map<string, { instance: FastifyInstance; ready: boolean }>();
  private readonly sockets = new Set<Socket>();
  private readonly handlers = new Set<AbortController>();
  private server: Server | null = null;
  private gateway: FastifyInstance | null = null;
  private started = false;
  private readonly lag = monitorEventLoopDelay({ resolution: 20 });
  private lagTimer?: ReturnType<typeof setInterval>;
  constructor(
    @Inject(AppInstallationReceiverTokenStore)
    private readonly tokens: AppInstallationReceiverTokenStore,
    @Inject(DatabaseAppInstallationContextProvider)
    private readonly installations: DatabaseAppInstallationContextProvider,
    @Inject(AppRuntimeRegistry) private readonly runtimes: AppRuntimeRegistry,
  ) {}
  async mount(
    definition: ZaytraAppDefinition,
    host: AppHostContext,
    runner: AppContextRunner,
    app: ZaytraApp,
  ): Promise<void> {
    if (this.started) {
      throw new KernelError("APP_HTTP_INGRESS_ALREADY_STARTED", "APP_HTTP_INGRESS_ALREADY_STARTED");
    }
    if (!definition.http) {
      return;
    }
    if (
      (definition.http.plugin as unknown as Record<symbol, unknown>)[Symbol.for("skip-override")]
    ) {
      throw new KernelError(
        "APP_HTTP_PLUGIN_ENCAPSULATION_REQUIRED",
        "APP_HTTP_PLUGIN_ENCAPSULATION_REQUIRED",
      );
    }
    const config = appsHttpConfiguration();
    const ips = createClientIpResolver(config.trusted_proxy_cidrs);
    const extensions = runtimeServerExtensions({ service: "apps", surface: "public" });
    const instance = fastify({
      logger: false,
      disableRequestLogging: true,
      bodyLimit: config.body_limit_bytes,
      trustProxy: ips.isTrusted,
    });
    await installServerExtensions(instance, extensions.fastify);
    const entry = { instance, ready: false };
    this.mounts.set(definition.manifest.code, entry);
    instance.setNotFoundHandler((_request, reply) => reply.code(404).send());
    instance.setErrorHandler<FastifyError>((error, request, reply) => {
      if (error.statusCode === 429) {
        logHandlerFailure(error, request, 429);
        reply
          .header("retry-after", reply.getHeader("retry-after") ?? 1)
          .code(429)
          .send();
        return;
      }
      if (error.code === "APP_HTTP_REDIS_UNAVAILABLE") {
        logHandlerFailure(error, request, 503);
        reply.header("retry-after", 60).code(503).send();
        return;
      }
      // Client errors (415 media type, 400 body parse or validation, 413) keep their status so
      // provider retry policies see them, but never leak framework details.
      const status = error.statusCode ?? 500;
      if (status >= 400 && status < 500) {
        logHandlerFailure(error, request, status);
        reply.code(status).send();
        return;
      }
      logHandlerFailure(error, request, 500);
      // The App plugin may have set its own content type (HTML, text) before failing.
      reply
        .type("application/json; charset=utf-8")
        .code(500)
        .send({ code: "APP_HTTP_HANDLER_FAILED" });
    });
    // Provider callbacks are often form-encoded; an App plugin may replace this parser in its own
    // scope with removeContentTypeParser, exactly as with Fastify's built-in JSON parser. Values are
    // the decoded strings as sent (a signature is verified over the original `data`); a repeated
    // field is rejected instead of silently keeping one copy, and the field count is bounded.
    instance.addContentTypeParser(
      "application/x-www-form-urlencoded",
      { parseAs: "string", bodyLimit: config.form_body_limit_bytes },
      (_request, body, done) => {
        const fields = Object.create(null) as Record<string, string>;
        let count = 0;
        for (const [key, value] of new URLSearchParams(body as string)) {
          count += 1;
          if (count > config.form_max_fields || Object.hasOwn(fields, key)) {
            done(
              Object.assign(new KernelError("APP_HTTP_FORM_INVALID", "APP_HTTP_FORM_INVALID"), {
                statusCode: 400,
              }),
              undefined,
            );
            return;
          }
          fields[key] = value;
        }
        done(null, fields);
      },
    );
    const contexts = new WeakMap<FastifyRequest, Readonly<AppExecutionContext>>();
    instance.register(
      async (scope) => {
        scope.addHook("onRequest", (request, reply, done) => {
          const params = request.params as {
            appCode: string;
            installationId: string;
            receiverToken: string;
          };
          void (async () => {
            if (
              params.appCode !== definition.manifest.code ||
              !(await this.tokens.verify(params.installationId, params.receiverToken))
            ) {
              reply.code(404).send();
              return;
            }
            let context;
            try {
              context = await this.installations.resolveServingById({
                installationId: params.installationId,
                appCode: definition.manifest.code,
              });
            } catch (error) {
              // Only a missing or non-serving installation is a 404; a database or broker failure
              // is temporary and the provider must retry.
              if (!(error instanceof AppInstallationUnavailableError)) {
                throw error;
              }
              reply.code(404).send();
              return;
            }
            contexts.set(request, context);
            runner.run(context, done);
          })().catch(() => {
            reply.header("retry-after", 60).code(503).send();
          });
        });
        // Route-aware budgets after the installation is known: provider callbacks and user launch
        // pages have separate buckets per client, so users opening pages never consume the
        // callback budget of the provider, and no single installation-wide bucket exists.
        scope.addHook("onRequest", async (request, reply) => {
          const kind = routeKind(request);
          const budget = config.rate_limit.per_route_client[kind];
          const { installationId } = request.params as { installationId: string };
          const usage = await consumeRateLimit(
            "route",
            `${installationId.toLowerCase()}:${kind}:${ips.resolve(request.raw)}`,
            budget.time_window_ms,
          ).catch(() => null);
          if (!usage) {
            return reply.header("retry-after", 60).code(503).send();
          }
          if (usage.current > budget.max) {
            return reply.header("retry-after", retryAfter(usage.ttl)).code(429).send();
          }
        });
        scope.addHook("onRequest", (_request, reply, done) => {
          if (this.runtimes.get(definition.manifest.code)?.status !== "READY") {
            reply.header("retry-after", 60).code(503).send();
            return;
          }
          done();
        });
        // Body parsing may resume on a socket resource created outside the ALS scope.
        scope.addHook("preValidation", (request, _reply, done) => {
          const context = contexts.get(request);
          if (!context) {
            return done(new KernelError("APP_HTTP_CONTEXT_MISSING", "APP_HTTP_CONTEXT_MISSING"));
          }
          runner.run(context, done);
        });
        scope.addHook("preHandler", (request, reply, done) => {
          const controller = new AbortController();
          this.handlers.add(controller);
          request.appHttp = {
            signal: controller.signal,
            deadlineAt: fromEpochMilliseconds(Date.now() + config.handler_timeout_ms),
          };
          const timer = setTimeout(() => {
            httpFailures.add(1, { reason: "handler_timeout", appCode: definition.manifest.code });
            controller.abort();
            // A handler that already wrote headers to the raw response is only signalled to
            // abort; a second status line cannot be sent.
            if (!reply.sent && !reply.raw.headersSent && !reply.raw.destroyed) {
              reply
                .type("application/json; charset=utf-8")
                .code(504)
                .send({ code: "APP_HTTP_HANDLER_TIMEOUT" });
            }
          }, config.handler_timeout_ms);
          const cleanup = () => {
            clearTimeout(timer);
            controller.abort();
            this.handlers.delete(controller);
            request.raw.off("aborted", cleanup);
            reply.raw.off("finish", cleanup);
            reply.raw.off("close", cleanup);
          };
          request.raw.once("aborted", cleanup);
          reply.raw.once("finish", cleanup);
          reply.raw.once("close", cleanup);
          done();
        });
        await scope.register(definition.http!.plugin, {
          host,
          handlers: definition.http!.handlers?.(app),
        });
      },
      { prefix: "/apps/:appCode/:installationId/:receiverToken" },
    );
  }
  async start(): Promise<void> {
    if (this.started) {
      throw new KernelError("APP_HTTP_INGRESS_ALREADY_STARTED", "APP_HTTP_INGRESS_ALREADY_STARTED");
    }
    this.started = true;
    this.lag.enable();
    this.lagTimer = setInterval(() => {
      eventLoopLag.record(this.lag.max / 1e6);
      this.lag.reset();
    }, 10000);
    this.lagTimer.unref();
    const config = appsHttpConfiguration();
    const ips = createClientIpResolver(config.trusted_proxy_cidrs);
    await pingUpstash();
    await Promise.allSettled(
      [...this.mounts.entries()].map(async ([appCode, entry]) => {
        try {
          await entry.instance.ready();
          entry.ready = true;
        } catch {
          const runtime = this.runtimes.get(appCode);
          if (runtime) {
            runtime.status = "FAILED";
            runtime.error = new KernelError(
              "APP_HTTP_PLUGIN_REGISTRATION_FAILED",
              "APP_HTTP_PLUGIN_REGISTRATION_FAILED",
            );
          }
          httpFailures.add(1, { reason: "plugin_registration", appCode });
        }
      }),
    );
    const respond = (reply: ServerResponse, code: number, retryAfter?: number) => {
      if (reply.headersSent) {
        return;
      }
      if (retryAfter) {
        reply.setHeader("Retry-After", retryAfter);
      }
      reply.writeHead(code);
      reply.end();
    };
    const dispatch = async (request: IncomingMessage, reply: ServerResponse) => {
      if (request.rawHeaders.length / 2 > config.max_headers_count) {
        respond(reply, 431);
        return;
      }
      const match =
        /^\/apps\/([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/([A-Za-z0-9_-]{43})(?:\/|$)/i.exec(
          request.url ?? "",
        );
      if (!match || /%(?![0-9a-f]{2})/i.test(request.url ?? "")) {
        respond(reply, 404);
        return;
      }
      const entry = this.mounts.get(match[1]!);
      if (!entry) {
        respond(reply, 404);
        return;
      }
      // Cheap bucket per installation and client before the receiver token is decrypted or the
      // installation is read. The path is only syntactically valid here, so the key proves nothing;
      // the per-IP limit above bounds how many such keys one client can create per window.
      const bucket = config.rate_limit.per_installation_client;
      const usage = await consumeRateLimit(
        "installation",
        `${match[2]!.toLowerCase()}:${ips.resolve(request)}`,
        bucket.time_window_ms,
      );
      if (usage.current > bucket.max) {
        respond(reply, 429, retryAfter(usage.ttl));
        return;
      }
      if (!entry.ready) {
        if (!(await this.tokens.verify(match[2]!, match[3]!))) {
          respond(reply, 404);
          return;
        }
        if (!this.runtimes.get(match[1]!)) {
          respond(reply, 404);
          return;
        }
        try {
          await this.installations.resolveServingById({
            installationId: match[2]!,
            appCode: match[1]!,
          });
        } catch (error) {
          if (!(error instanceof AppInstallationUnavailableError)) {
            throw error;
          }
          respond(reply, 404);
          return;
        }
        respond(reply, 503, 60);
        return;
      }
      entry.instance.routing(request, reply);
    };
    const gateway = fastify({ logger: false, disableRequestLogging: true });
    await gateway.register(rateLimit, {
      global: false,
      max: config.rate_limit.per_ip.max,
      timeWindow: config.rate_limit.per_ip.time_window_ms,
      keyGenerator: (request) => ips.resolve(request.raw),
      store: upstashRateLimitStore("ip"),
      addHeadersOnExceeding: {
        "x-ratelimit-limit": false,
        "x-ratelimit-remaining": false,
        "x-ratelimit-reset": false,
      },
      addHeaders: {
        "x-ratelimit-limit": false,
        "x-ratelimit-remaining": false,
        "x-ratelimit-reset": false,
      },
    });
    gateway.setErrorHandler<FastifyError>((error, request, reply) => {
      if (error.statusCode === 429) {
        logHandlerFailure(error, request, 429);
        reply
          .header("retry-after", reply.getHeader("retry-after") ?? 1)
          .code(429)
          .send();
        return;
      }
      logHandlerFailure(error, request, 503);
      reply.header("retry-after", 60).code(503).send();
    });
    gateway.get("/healthz", async (_request, reply) => {
      await pingUpstash();
      reply.code(200).send();
    });
    gateway.all(
      "/*",
      {
        onRequest: [
          (request, reply, done) => {
            if (request.raw.rawHeaders.length / 2 > config.max_headers_count) {
              reply.code(431).send();
              return;
            }
            done();
          },
          gateway.rateLimit(),
          async (request, reply) => {
            reply.hijack();
            try {
              await dispatch(request.raw, reply.raw);
            } catch (error) {
              logHandlerFailure(error, request, 503);
              httpFailures.add(1, { reason: "ingress_unavailable" });
              respond(reply.raw, 503, 60);
            }
          },
        ],
      },
      () => undefined,
    );
    await gateway.ready();
    this.gateway = gateway;
    this.server = createServer(
      {
        maxHeaderSize: config.max_header_bytes,
        requestTimeout: config.request_timeout_ms,
        headersTimeout: config.headers_timeout_ms,
        keepAliveTimeout: config.keep_alive_timeout_ms,
      },
      gateway.routing,
    );
    this.server.maxHeadersCount = config.max_headers_count + 1;
    this.server.setTimeout(config.connection_timeout_ms, (socket) => socket.destroy());
    this.server.on("connection", (socket) => {
      this.sockets.add(socket);
      socket.once("close", () => this.sockets.delete(socket));
    });
    this.server.on("clientError", (_error, socket) => {
      if (socket.writable) {
        socket.end("HTTP/1.1 431 Request Header Fields Too Large\r\nConnection: close\r\n\r\n");
      }
    });
    await new Promise<void>((resolve, reject) => {
      this.server!.once("error", reject);
      this.server!.listen(config.port, "0.0.0.0", resolve);
    });
  }
  async stop(): Promise<void> {
    if (this.lagTimer) {
      clearInterval(this.lagTimer);
    }
    this.lag.disable();
    const server = this.server;
    this.server = null;
    if (server) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          for (const handler of this.handlers) {
            handler.abort();
          }
          for (const socket of this.sockets) {
            socket.destroy();
          }
          resolve();
        }, appsHttpConfiguration().shutdown_timeout_ms);
        server.close(() => {
          clearTimeout(timer);
          resolve();
        });
        server.closeIdleConnections();
      });
    }
    await Promise.allSettled([...this.mounts.values()].map((entry) => entry.instance.close()));
    await this.gateway?.close();
    this.gateway = null;
    this.mounts.clear();
  }
}
