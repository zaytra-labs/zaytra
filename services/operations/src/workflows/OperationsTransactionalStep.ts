import { createTransactionalStep, createCommandEffects } from "@zaytra/service-runtime";
import type { Kernel } from "../kernel/Kernel.js";
export const TransactionalStep = () =>
  createTransactionalStep<{ transactionKernel: Kernel }>({
    txManager: (x) => x.transactionKernel.txManager,
    dataSource: (x) => x.transactionKernel.dbosDataSource,
  });
export const CommandEffects = createCommandEffects<Kernel>(TransactionalStep);
