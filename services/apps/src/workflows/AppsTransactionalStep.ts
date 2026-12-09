import { createTransactionalStep } from "@zaytra/service-runtime";
import type { AppsWorkflowKernel } from "./AppsWorkflowKernel.js";

interface AppsTransactionalStepHost {
  readonly transactionKernel: AppsWorkflowKernel;
}

export function TransactionalStep(): MethodDecorator {
  return createTransactionalStep<AppsTransactionalStepHost>({
    txManager: (self) => self.transactionKernel.repository.txManager,
    dataSource: (self) => self.transactionKernel.repository.dbosDataSource,
  });
}
