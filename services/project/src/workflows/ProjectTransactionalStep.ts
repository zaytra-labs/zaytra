import { createTransactionalStep } from "@zaytra/service-runtime";
import { Kernel } from "../kernel/Kernel.js";

interface ProjectTransactionalStepHost {
  readonly transactionKernel: Kernel;
}

/** Runs a Project workflow database write with its DBOS checkpoint atomically. */
export function TransactionalStep(): MethodDecorator {
  return createTransactionalStep<ProjectTransactionalStepHost>({
    txManager: (self) => self.transactionKernel.repository.txManager,
    dataSource: (self) => self.transactionKernel.repository.dbosDataSource,
  });
}
