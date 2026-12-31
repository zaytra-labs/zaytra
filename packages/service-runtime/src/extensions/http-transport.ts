import type { request, IncomingMessage, ClientRequest } from "node:http";
import { ExecutionObservers } from "@zaytra/workflow-runtime";
import { providerExecutionExtensions } from "./index.js";
import { runtimeLogger } from "./execution.js";

/** Origin and path only: query strings of presigned or provider URLs can carry credentials. */
function requestUrl(pending: ClientRequest): string | undefined {
  try {
    const host = pending.getHeader("host") ?? pending.host;
    return `${pending.protocol}//${String(host)}${pending.path.split("?")[0]}`;
  } catch {
    return undefined;
  }
}

/** A new transport object for client constructor options; the original SDK is untouched. */
export function createObservedHttpTransport(
  transport: { request: typeof request },
  {
    redactRequest,
    ...descriptor
  }: { service: string; dependency: string; redactRequest?: boolean },
): { request: typeof request } {
  const diagnostic = (error: unknown) =>
    error && redactRequest ? new Error("Dependency request failed") : error;
  const extensions = providerExecutionExtensions({ ...descriptor, operations: ["request"] });
  if (!extensions) {
    return transport;
  }
  const observers = new ExecutionObservers({ ...extensions, reportError: undefined });
  return {
    request: ((...args: Parameters<typeof request>) => {
      const finish = observers.begin({
        boundary: "dependency",
        ...descriptor,
        operation: "request",
      });
      const started = performance.now();
      try {
        const pending = Reflect.apply(transport.request, transport, args) as ReturnType<
          typeof request
        >;
        let response: IncomingMessage | undefined;
        let completed = false;
        const complete = (error?: unknown) => {
          if (completed) {
            return;
          }
          completed = true;
          pending.off("error", onError);
          pending.off("response", onResponse);
          pending.off("close", onClose);
          response?.off("end", onEnd);
          response?.off("close", onResponseClose);
          response?.off("error", onError);
          finish(error ? "error" : "success", undefined, diagnostic(error));
          // 404 is a routine answer to existence checks (S3 HeadObject); keep it out of warn.
          if (error) {
            runtimeLogger()?.[response?.statusCode === 404 ? "debug" : "warn"](
              {
                provider: descriptor.dependency,
                service: descriptor.service,
                method: pending.method,
                status_code: response?.statusCode,
                duration_ms: Math.round(performance.now() - started),
                url: redactRequest ? undefined : requestUrl(pending),
                error: diagnostic(error),
              },
              "Provider request failed",
            );
          }
        };
        const onError = (error: Error) => complete(error);
        const onEnd = () => {
          const status = response?.statusCode ?? 200;
          complete(
            status >= 400
              ? Object.assign(new Error("Dependency request failed"), { statusCode: status })
              : undefined,
          );
        };
        const onResponseClose = () =>
          response?.complete ? onEnd() : complete(new Error("Dependency response interrupted"));
        const onClose = () => {
          if (!response) {
            complete(new Error("Dependency request interrupted"));
          }
        };
        const onResponse = (incoming: IncomingMessage) => {
          response = incoming;
          incoming.once("end", onEnd);
          incoming.once("close", onResponseClose);
          incoming.once("error", onError);
        };
        pending.once("error", onError);
        pending.once("response", onResponse);
        pending.once("close", onClose);
        return pending;
      } catch (error) {
        finish("error", undefined, diagnostic(error));
        runtimeLogger()?.warn(
          {
            provider: descriptor.dependency,
            service: descriptor.service,
            duration_ms: Math.round(performance.now() - started),
            error: diagnostic(error),
          },
          "Provider request failed",
        );
        throw error;
      }
    }) as typeof request,
  };
}
