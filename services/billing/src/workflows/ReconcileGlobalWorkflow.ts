import { ServiceWorkflow, runtimeOf, TransactionalStep } from "@zaytra/service-framework";
import { Workflow, isTransientOperationFailure } from "@zaytra/service-runtime";
import { WorkflowStep, SideEffectStep } from "@zaytra/workflow-runtime";
import { local, store } from "../context.js";
import { reconcileAccount, type Command, type Observation, type Receipt } from "../platform.js";
import type { Snapshot } from "../domain.js";
import { exclusive } from "../application/exclusive.js";
import { syncSeats } from "../application/seats.js";
import { collectHistory, type HistoryRequest } from "../providers/history.js";
import { providerDefinition } from "../providers/index.js";

const denials = new Set([
  "IDEMPOTENCY_CONFLICT",
  "FORBIDDEN",
  "INVALID_TARGET",
  "UNKNOWN_PROFILE",
  "UNKNOWN_LIMIT",
  "INVALID_OVERRIDE",
  "PENDING_CHANGE_CONFLICT",
  "VALUE_ABOVE_CEILING",
  "INVALID_INPUT",
  "INVALID_EFFECTIVE_INTERVAL",
  "MISSING_CURRENT_ASSIGNMENT",
  "PROVISION_CONFLICT",
  "INVALID_LIMIT",
]);

type Sync = { scope: string; org: string; retry: boolean; receiptsOnly: boolean };
export class BillingReconcileGlobalWorkflow extends ServiceWorkflow<Sync, void> {
  @Workflow("reconcileGlobal", {
    execution: "queued",
    queue: "background_operations",
    partition: "global",
    partitionDiscriminatorPath: "org",
    group: "operations",
    serviceAccess: { callers: ["billing"], scope: "instance" },
  })
  async run(input: Sync) {
    if (input.retry) {
      await this.retryRejected(input);
    }
    const state = await this.read(input);
    if (!state) {
      return;
    }
    let first = true;
    await reconcileAccount(
      state.pending,
      async () => {
        const { events, checkouts, full, changes, readAt } = await this.openRecords(
          input,
          state.customer,
        );
        // Earlier work for this account can drain multiple webhook deliveries at once.
        if (first && input.receiptsOnly && !events.length && !state.pending && !full) {
          return null;
        }
        const audit = full || (first && input.retry);
        first = false;
        const snapshot = await collectHistory(
          providerDefinition(state.provider).planHistory,
          (page) => this.fetchPage(input, state.customer, page),
          checkouts,
          audit ? undefined : changes,
        );
        const observed = await this.observe(input);
        return this.commit(input, state.customer, events, snapshot, observed, audit, readAt);
      },
      async (command) => {
        const result = await this.dispatch(input, command);
        if (!result) {
          return false;
        }
        await this.confirm(input, command, result);
        return result.ok;
      },
    );
    await this.updateSeats(input, state.customer);
  }

  @SideEffectStep()
  private async updateSeats(input: Sync, customer: string) {
    const runtime = runtimeOf(this);
    const b = local(runtime, input.scope);
    const repo = store(runtime);
    // The next sweep retries when the owner is changing the plan at this moment.
    await exclusive(
      repo,
      input.org,
      async (guard) => {
        const account = await repo.account(input.org);
        await syncSeats(b, input.org, customer, account?.subscriptions ?? [], guard);
        return {};
      },
      0,
    );
  }

  @TransactionalStep()
  private async retryRejected(input: Sync) {
    local(runtimeOf(this), input.scope);
    await store(runtimeOf(this)).retry(input.org);
  }
  @WorkflowStep()
  private async read(input: Sync) {
    const runtime = runtimeOf(this);
    const b = local(runtime, input.scope);
    const repo = store(runtime);
    const account = await repo.account(input.org);
    if (!account?.customer) {
      return null;
    }
    return {
      customer: account.customer,
      provider: b.config.provider,
      pending: b.platform ? account.pending : null,
    };
  }
  @WorkflowStep()
  private async openRecords(input: Sync, customer: string) {
    const runtime = runtimeOf(this);
    const b = local(runtime, input.scope);
    const repo = store(runtime);
    return {
      readAt: Date.now(),
      ...(await repo.syncBatch(customer)),
      checkouts: b.provider.checkoutMode === "embedded" ? await repo.checkouts.open(customer) : [],
    };
  }
  @SideEffectStep()
  private async observe(input: Sync) {
    const platform = local(runtimeOf(this), input.scope).platform;
    return platform ? platform.observe(input.org) : null;
  }
  @WorkflowStep()
  private async fetchPage(input: Sync, customer: string, page: HistoryRequest) {
    return local(runtimeOf(this), input.scope).provider.readPage(customer, page);
  }
  @TransactionalStep()
  private async commit(
    input: Sync,
    customer: string,
    events: string[],
    data: Snapshot,
    observed: Observation | null,
    full: boolean,
    readAt: number,
  ) {
    const runtime = runtimeOf(this);
    return store(runtime).record(
      local(runtime, input.scope).config,
      input.org,
      customer,
      events,
      data,
      observed,
      full,
      readAt,
    );
  }
  @SideEffectStep()
  private async dispatch(input: Sync, command: Command): Promise<Receipt | null> {
    const platform = local(runtimeOf(this), input.scope).platform;
    if (!platform) {
      return null;
    }
    if (input.org !== command.input.organizationId) {
      throw Error("Pending command needs its original organization");
    }
    try {
      return await platform.send(command);
    } catch (error) {
      if (
        !error ||
        typeof error !== "object" ||
        isTransientOperationFailure(error) ||
        ("outcome" in error && error.outcome === "unknown")
      ) {
        return null;
      }
      const message = error instanceof Error ? error.message : "";
      const code = "code" in error ? String(error.code) : message;
      if (denials.has(code) || code.startsWith("INVALID_LIMIT:")) {
        return { ok: false, error: code };
      }
      if ("errors" in error && Array.isArray(error.errors)) {
        const denied = error.errors.find((e) => denials.has(e?.code));
        if (denied) {
          return { ok: false, error: denied.code };
        }
      }
      return null;
    }
  }
  @TransactionalStep()
  private async confirm(input: Sync, command: Command, result: Receipt) {
    const runtime = runtimeOf(this);
    local(runtime, input.scope);
    await store(runtime).confirm(input.org, command.input.commandKey, result);
  }
}
