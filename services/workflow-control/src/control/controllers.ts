import type { Repository } from "../repositories/Repository.js";
import { CommandRouter } from "./commandRouter.js";
import { ControlError } from "./errors.js";

export class Controllers {
  constructor(
    private readonly repository: Repository,
    private readonly router: CommandRouter,
    private readonly warn: (message: string) => void,
  ) {}
  /** Expiry pass: recovery sees incarnations that became DEAD in the same pass. */
  async tick() {
    await this.repository.control.expire();
    for (const target of await this.repository.control.deadCandidates()) {
      try {
        await this.router.recover(target.application_id, target.id);
      } catch (error) {
        if (
          error instanceof ControlError &&
          ["NO_HEALTHY_EXECUTOR", "RECOVERY_IN_PROGRESS", "EXECUTOR_NOT_DEAD"].includes(error.code)
        ) {
          continue;
        }
        this.warn(`Recovery: ${String(error)}`);
      }
    }
  }
}
