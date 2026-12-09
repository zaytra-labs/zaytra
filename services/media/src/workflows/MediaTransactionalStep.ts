import { createTransactionalStep } from "@zaytra/service-runtime";
import { Kernel } from "../kernel/Kernel.js";

interface MediaTransactionalStepHost {
  readonly transactionKernel: Kernel;
}

export function TransactionalStep(): MethodDecorator {
  return createTransactionalStep<MediaTransactionalStepHost>({
    txManager: (self) => self.transactionKernel.repository.txManager,
    dataSource: (self) => self.transactionKernel.repository.dbosDataSource,
  });
}
