import type { WorkflowExecutionContext } from "../core/types.js";
import { retryDurableOperation } from "../step/retryOperation.js";
import type { CommandResults } from "./CommandResults.js";

export interface CommandEffects {
  /** The receiver must deduplicate a successful delivery whose acknowledgement was lost. */
  run(name: string, work: () => Promise<unknown>): Promise<void>;
}

/** Bind the owning service's transaction decorator without a service-runtime dependency. */
export function createCommandEffects<
  TKernel extends { repository: { commandResults: CommandResults } },
>(
  step: () => MethodDecorator,
  retry: typeof retryDurableOperation = retryDurableOperation,
): new (kernel: TKernel, context: WorkflowExecutionContext | undefined) => CommandEffects {
  class ServiceCommandEffects implements CommandEffects {
    constructor(
      readonly transactionKernel: TKernel,
      private readonly registry: WorkflowExecutionContext | undefined,
    ) {}
    async run(name: string, work: () => Promise<unknown>) {
      const key = "effect:" + name;
      if (await retry(() => this.hasCommandEffect(key))) {
        return;
      }
      await work();
      await retry(() => this.recordCommandEffect(key));
    }
    @step()
    private async hasCommandEffect(key: string) {
      const row = await this.transactionKernel.repository.commandResults.read<boolean>(
        this.registry,
        key,
      );
      return row?.value === true;
    }
    @step()
    private recordCommandEffect(key: string) {
      return this.transactionKernel.repository.commandResults.once(
        this.registry,
        key,
        async () => true,
      );
    }
  }
  return ServiceCommandEffects;
}
