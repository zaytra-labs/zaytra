import type { Request, Kernel } from "../../../kernel/Kernel.js";

export type ApplyEntitlementsInput = Readonly<Request>;
export type ApplyEntitlementsResult =
  Readonly<Awaited<ReturnType<Kernel["mutate"]>>> | { readonly state: "PURGED" };
