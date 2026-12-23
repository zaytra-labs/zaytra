import { CacheSession } from "@zaytra/cache";
import { AsyncLocalStorage } from "node:async_hooks";
import type { ServiceContext } from "./types.js";

const storage = new AsyncLocalStorage<ServiceContext>();

/**
 * Sets the service context for the current async execution context
 * Should be called by middleware at the beginning of request processing
 */
export function setContext(ctx: ServiceContext): void {
  const session = CacheSession.enter(
    new CacheSession({
      organizationId: ctx.adminContext?.organizationId ?? undefined,
      projectId: ctx.adminContext?.project?.id,
      user: ctx.adminContext?.user.id,
    }),
  );
  for (const loader of Object.values(ctx.loaders)) {
    if (loader && typeof loader === "object" && "clearAll" in loader) {
      session.loaders.add(loader as { clearAll(): unknown });
    }
  }
  storage.enterWith(ctx);
}

/**
 * Gets the service context from the current async execution context
 * Throws error if context is not available
 */
export function getContext(): ServiceContext {
  const ctx = storage.getStore();
  if (!ctx) {
    throw new Error("Service context not available - ensure middleware is properly configured");
  }
  return ctx;
}

/**
 * Gets the service context from the current async execution context
 * Returns null if context is not available
 */
export function getContextSafe(): ServiceContext | null {
  return storage.getStore() ?? null;
}

/**
 * Runs a function within a specific service context
 * Useful for testing or special execution scenarios
 */
export async function runWithContext<T>(context: ServiceContext, fn: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    storage.run(context, async () => {
      try {
        const work = () => {
          const session = CacheSession.current()!;
          for (const loader of Object.values(context.loaders)) {
            if (loader && typeof loader === "object" && "clearAll" in loader) {
              session.loaders.add(loader as { clearAll(): unknown });
            }
          }
          return fn();
        };
        const result = await (CacheSession.current() ? work() : CacheSession.run(work));
        resolve(result);
      } catch (error) {
        reject(error);
      }
    });
  });
}
