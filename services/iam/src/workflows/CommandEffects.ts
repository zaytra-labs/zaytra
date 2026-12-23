import { createCommandEffects, retryDurableOperation } from "@zaytra/service-runtime";
import type { Kernel } from "../kernel/Kernel.js";
import { TransactionalStep } from "./IamTransactionalStep.js";

export const CommandEffects = createCommandEffects<Kernel>(
  TransactionalStep,
  retryDurableOperation,
);
