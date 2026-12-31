import { createTransactionalStep, KernelError } from "@zaytra/service-runtime";
import { withoutDeadlockRetries } from "@zaytra/workflow-runtime";
import type { Kernel } from "../kernel/Kernel.js";

interface IamTransactionalStepHost {
  readonly transactionKernel: Kernel;
}

export function TransactionalStep(): MethodDecorator {
  const decorate = createTransactionalStep<IamTransactionalStepHost>({
    txManager: (self) => self.transactionKernel.repository.txManager,
    dataSource: (self) => self.transactionKernel.repository.dbosDataSource,
  });
  return (target, key, descriptor: PropertyDescriptor) => {
    // Include the datasource commit and errors restored from checkpoints.
    const decorated = decorate(target, key, descriptor) ?? descriptor;
    const original = decorated.value;
    decorated.value = async function (this: unknown, ...args: unknown[]) {
      try {
        return await withoutDeadlockRetries(() => original.apply(this, args));
      } catch (error) {
        const seen = new Set<object>();
        let current: unknown = error;
        while (current && typeof current === "object" && !seen.has(current)) {
          seen.add(current);
          if ("code" in current && (current.code === "40P01" || current.code === "55P03")) {
            throw new KernelError("IAM transaction lock failure", current.code, undefined, {
              cause: error,
              retryable: false,
            });
          }
          current = "cause" in current ? current.cause : undefined;
        }
        throw error;
      }
    };
    return decorated;
  };
}
