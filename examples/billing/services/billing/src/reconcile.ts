import { decide, observe, type Inputs } from "./decisions.js";
import type {
  Account,
  Action,
  Command,
  History,
  Notice,
  Receipt,
  Summary,
  Target,
} from "./contracts.js";

export interface Steps {
  pending(): Promise<Command | null>;
  load(): Promise<{ account: Account; notices: Notice[] }>;
  snapshot(): Promise<Omit<Inputs, "account">>;
  key(index: number, kind: Action["kind"]): string;
  resolve(action: Action, commandKey: string): Promise<Command>;
  send(command: Command): Promise<Receipt | null>;
  settle(command: Command, receipt: Receipt): Promise<void>;
  wait(milliseconds: number): Promise<void>;
  complete(
    account: Account,
    history: History,
    notices: Notice[],
    customer: string | null,
    owner: string | null,
    summary: Summary,
  ): Promise<void>;
}

/** Each operation maps to one receipt, DBOS checkpoint or durable timer in ReconcileGlobalWorkflow. */
export async function reconcile(target: Target, steps: Steps) {
  let latestCommand: string | undefined;
  async function deliver(command: Command) {
    if (command.instance !== target.instance || command.org !== target.org)
      throw Error("Command scope mismatch");
    for (let attempt = 0; ; attempt++) {
      const receipt = await steps.send(command);
      if (receipt) {
        await steps.settle(command, receipt);
        if (!receipt.ok) return receipt.error;
        if (command.action.kind === "operations.applyEntitlements")
          latestCommand = command.commandKey;
        return;
      }
      // Leave the command unresolved. The next scan or notice resumes this
      // exact payload before making any other decision for the organization.
      if (attempt >= 5) return "PENDING";
      await steps.wait(500 * 2 ** attempt);
    }
  }

  const pending = await steps.pending();
  const recoveredError = pending && (await deliver(pending));
  if (recoveredError === "PENDING") return;
  let rejection = recoveredError || undefined;
  for (let index = 0; ; index++) {
    // A provider decision may only follow a definitive outcome for the previous command.
    const { account, notices } = await steps.load();
    const snapshot = await steps.snapshot();
    const { org, email, customer } = snapshot;
    if (
      account.instance !== target.instance ||
      account.org !== target.org ||
      org.organizationId !== target.org
    )
      throw Error("Account scope mismatch");
    const history = observe(account.history, notices, org, email);
    const { action, summary } = decide({ ...snapshot, account: { ...account, history } });
    const applied = latestCommand ?? account.summary?.latestCommand;
    if (applied && org.lifecycle !== "PURGED" && org.lifecycle !== "CANCELLED") {
      summary.latestCommand = applied;
      if (!history.confirmed?.includes(applied)) summary.synchronized = false;
    }
    if (rejection) summary.review.push(rejection);
    if (!action || rejection) {
      await steps.complete(
        account,
        history,
        notices,
        customer?.id ?? null,
        org.ownerUserId,
        summary,
      );
      return;
    }
    const command = await steps.resolve(action, steps.key(index, action.kind));
    rejection = await deliver(command);
    if (rejection === "PENDING") return;
  }
}
