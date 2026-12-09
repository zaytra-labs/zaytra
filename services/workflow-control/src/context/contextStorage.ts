import { AsyncLocalStorage } from "node:async_hooks";
import type { ServiceContext } from "./types.js";

const storage = new AsyncLocalStorage<ServiceContext>();

export function setContext(context: ServiceContext): void {
  storage.enterWith(context);
}

export function getContext(): ServiceContext {
  const context = storage.getStore();
  if (!context) throw new Error("Workflow-control service context is not available");
  return context;
}
