import {
  DBOS,
  Workflow,
  SideEffectStep,
  hashContent,
  isTransientOperationFailure,
} from "zaytra/runtime";
import { ServiceWorkflow, TransactionalStep } from "zaytra/service";
import type { IAM, Operations } from "zaytra/broker";
import type { MockProvider } from "../provider/MockProvider.js";
import type { LedgerRepository } from "../repositories/LedgerRepository.js";
import { reconcile } from "../reconcile.js";
import type {
  Account,
  Action,
  Command,
  History,
  Notice,
  Receipt,
  Summary,
  Target,
} from "../contracts.js";

const denials = new Set([
  "IDEMPOTENCY_CONFLICT",
  "FORBIDDEN",
  "INVALID_TARGET",
  "UNKNOWN_PROFILE",
  "UNKNOWN_LIMIT",
  "Unknown customer",
  "Unknown provider charge",
  "Unknown provider command",
  "INVALID_OVERRIDE",
  "PENDING_CHANGE_CONFLICT",
  "VALUE_ABOVE_CEILING",
  "INVALID_INPUT",
  "INVALID_EFFECTIVE_INTERVAL",
  "MISSING_CURRENT_ASSIGNMENT",
  "PROVISION_CONFLICT",
  "INVALID_LIMIT",
]);

export class ReconcileGlobalWorkflow extends ServiceWorkflow<Target, void> {
  private get ledger(): LedgerRepository {
    return this.repos.ledger;
  }
  private get provider(): MockProvider {
    return this.services.provider;
  }

  // This partition spans every subscription, event source, profile change and hold for the account.
  @Workflow("reconcileGlobal", {
    queue: "background_operations",
    partition: "global",
    partitionDiscriminatorPath: "org",
    serviceAccess: { callers: ["billing"], scope: "instance" },
  })
  async run(target: Target) {
    if (target.instance !== this.ctx.scope.instanceId) throw Error("Instance mismatch");
    await reconcile(target, {
      pending: () => this.pending(target),
      load: () => this.load(target),
      snapshot: async () => ({
        ...(await this.snapshot(target)),
        prices: this.config.prices,
        now: await DBOS.now(),
      }),
      key: (index, kind) =>
        hashContent([target.instance, target.org, this.ctx.requestId, index, kind]),
      resolve: (action, key) => this.resolve(target, action, key),
      send: async (command) => {
        try {
          return await this.send(command);
        } catch (error) {
          // A step deadline can fire outside the broker call. The original command stays pending.
          if (
            (error instanceof Error && error.name === "StepTimeoutError") ||
            isTransientOperationFailure(error)
          )
            return null;
          throw error;
        }
      },
      settle: (command, receipt) => this.settle(command, receipt),
      wait: (ms) => DBOS.sleep(ms),
      complete: (...args) => this.complete(...args),
    });
  }

  @TransactionalStep()
  private pending(target: Target) {
    return this.ledger.pending(target);
  }

  @TransactionalStep()
  private load(target: Target) {
    return this.ledger.load(target);
  }

  @SideEffectStep()
  private async snapshot(target: Target) {
    const input = { organizationId: target.org };
    const { items } = await this.broker.call<IAM.ListOrganizationStatesResult>(
      "iam.listOrganizationStates",
      input,
    );
    const org = items[0];
    if (!org || org.organizationId !== target.org) throw Error("Organization state unavailable");
    const policy = await this.broker.call<Operations.GetEntitlementStateResult>(
      "operations.getEntitlementState",
      input,
    );
    let email: string | undefined;
    if (org.ownerUserId && ["ACTIVE", "PENDING_DELETION"].includes(org.lifecycle)) {
      try {
        const owner = await this.broker.call<IAM.GetOrganizationOwnerContactResult>(
          "iam.getOrganizationOwnerContact",
          { ...input, ownerUserId: org.ownerUserId },
        );
        email = owner.email;
      } catch (error) {
        if (isTransientOperationFailure(error)) throw error;
        // A contact grant and verified address are independent of lifecycle delivery.
        // Leave the mapping for review and never substitute a previous owner's address.
      }
    }
    const customer = await this.provider.current(target);
    return { org, policy, email, customer };
  }

  @TransactionalStep()
  private resolve(target: Target, action: Action, commandKey: string) {
    return this.ledger.resolve(target, action, commandKey);
  }

  @SideEffectStep()
  private async send(command: Command): Promise<Receipt | null> {
    const { action, commandKey } = command;
    try {
      if (action.kind === "operations.applyEntitlements") {
        const result = await this.broker.call<Operations.ApplyEntitlementsResult>(action.kind, {
          ...action.body,
          commandKey,
        });
        return { ok: true, result };
      }
      if (action.kind === "iam.setHold" || action.kind === "iam.clearHold") {
        const result = await this.broker.call<IAM.HoldResult>(action.kind, {
          ...action.body,
          commandKey,
        });
        return "error" in result ? { ok: false, error: result.error } : { ok: true, result };
      }
      return { ok: true, result: await this.provider.apply(command) };
    } catch (error) {
      if (
        !error ||
        typeof error !== "object" ||
        ("outcome" in error && error.outcome === "unknown") ||
        isTransientOperationFailure(error)
      )
        return null;
      const code =
        "code" in error && typeof error.code === "string"
          ? error.code
          : "message" in error
            ? String(error.message)
            : "";
      if (denials.has(code) || code.startsWith("INVALID_LIMIT:")) return { ok: false, error: code };
      if (error && typeof error === "object" && "errors" in error && Array.isArray(error.errors)) {
        const denial = error.errors.find((item) => denials.has(item?.code));
        if (denial) return { ok: false, error: denial.code };
      }
      // An unknown outcome never advances to a newer provider decision.
      return null;
    }
  }

  @TransactionalStep()
  private settle(command: Command, receipt: Receipt) {
    return this.ledger.settle(command, receipt);
  }

  @TransactionalStep()
  private complete(
    account: Account,
    history: History,
    notices: Notice[],
    customerId: string | null,
    ownerId: string | null,
    summary: Summary,
  ) {
    return this.ledger.complete(account, history, notices, customerId, ownerId, summary);
  }
}
