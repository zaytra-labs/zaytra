import { createCommandEffects } from "@zaytra/service-runtime";
import type { Kernel } from "../kernel/Kernel.js";
import { TransactionalStep } from "./MediaTransactionalStep.js";

export const CommandEffects = createCommandEffects<Kernel>(TransactionalStep);
