import type { IAM } from "zaytra/broker";
import { ServiceWorkflow, TransactionalStep } from "zaytra/service";
import { Workflow, ChildWorkflowStep, SideEffectStep, hashContent } from "zaytra/runtime";
import { enqueue } from "../intake.js";
import type { Notice } from "../contracts.js";

export class ScanGlobalWorkflow extends ServiceWorkflow<{ bucket: string }, void> {
  @Workflow("scanGlobal", {
    queue: "background_operations",
    partition: "global",
    serviceAccess: { callers: ["billing"], scope: "instance" },
  })
  async run({ bucket }: { bucket: string }) {
    const instance = this.ctx.scope.instanceId!;
    // An earlier page may already have advanced past a failed account. Redrive its
    // pending command before continuing the scan, including on a new scheduler bucket.
    let after: string | null = null;
    for (;;) {
      const pending: string[] = await this.unfinished(instance, after);
      if (!pending.length) break;
      for (const org of pending)
        await this.start({ instance, org, id: bucket, source: "reconnect" });
      after = pending.at(-1)!;
    }
    let cursor = await this.cursor(instance);
    do {
      const page = await this.readPage(cursor);
      const notices: Notice[] = page.items.map((observed) => ({
        instance,
        org: observed.organizationId,
        id: bucket + "/" + hashContent(observed),
        source: "scan",
        observed,
      }));
      const stored = await this.store(notices);
      for (const notice of stored) await this.start(notice);
      cursor = page.nextCursor;
      await this.advance(instance, cursor);
    } while (cursor);
  }

  @TransactionalStep()
  private async unfinished(instance: string, after: string | null): Promise<string[]> {
    return this.repos.ledger.unfinished(instance, after);
  }
  @TransactionalStep()
  private async cursor(instance: string): Promise<string | null> {
    return this.repos.ledger.cursor(instance);
  }
  @SideEffectStep()
  private async readPage(cursor: string | null) {
    return this.broker.call<IAM.ListOrganizationStatesResult>("iam.listOrganizationStates", {
      ...(cursor ? { cursor } : {}),
      limit: 50,
    });
  }
  @TransactionalStep()
  private async store(notices: Notice[]): Promise<Notice[]> {
    return this.repos.ledger.receive(notices);
  }
  @ChildWorkflowStep()
  private async start(notice: Parameters<typeof enqueue>[1]) {
    await enqueue(this.broker, notice);
  }
  @TransactionalStep()
  private async advance(instance: string, cursor: string | null) {
    await this.repos.ledger.advance(instance, cursor);
  }
}
