import { createCommandEffects } from "@zaytra/service-runtime";
import type { AppsWorkflowKernel } from "./AppsWorkflowKernel.js";
import { TransactionalStep } from "./AppsTransactionalStep.js";

export const CommandEffects = createCommandEffects<AppsWorkflowKernel>(TransactionalStep);
