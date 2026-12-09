import { createTransactionalStep } from "@zaytra/service-runtime";
import { Kernel } from "../kernel/Kernel.js";

interface IamTransactionalStepHost {
  readonly transactionKernel: Kernel;
}

export function TransactionalStep(): MethodDecorator {
  return createTransactionalStep<IamTransactionalStepHost>({
    txManager: (self) => self.transactionKernel.repository.txManager,
    dataSource: (self) => self.transactionKernel.repository.dbosDataSource,
  });
}
