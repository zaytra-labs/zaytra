import type { IAM } from "zaytra/broker";
import { ServiceActions } from "zaytra/service";
import { Action, type BrokerCallContext } from "zaytra/runtime";
import { subscriptions } from "../intake.js";
import type { MockProvider } from "../provider/MockProvider.js";
import type { LedgerRepository } from "../repositories/LedgerRepository.js";
import { classify } from "../decisions.js";

const trusted = (service: string) => (ctx: BrokerCallContext) =>
  !ctx.app &&
  !ctx.eventHandler &&
  !ctx.adminContext &&
  ctx.caller.kind === "action" &&
  ctx.caller.service === service;
const iam = trusted("iam");

export class BillingActions extends ServiceActions {
  @Action("intakeReady", { readOnly: true, allowCaller: trusted("billing") })
  async intakeReady() {
    return subscriptions.every((type) => this.broker.hasAction("billing." + type));
  }

  private async authorize(
    request: IAM.RecoveryRequest,
    call: BrokerCallContext,
    operation: "balance" | "payment",
  ) {
    if (!iam(call) || request.operation !== operation) throw Error("FORBIDDEN");
    const grant = await this.broker.call<IAM.RecoveryAuthorization | null>(
      "iam.authorizeBillingRecovery",
      request,
    );
    if (!grant) throw Error("FORBIDDEN");
    const provider: MockProvider = this.services.provider;
    const ledger: LedgerRepository = this.repos.ledger;
    const target = {
      instance: this.broker.getWorkflowRegistry().instanceId,
      org: grant.organizationId,
    };
    const [account] = await ledger.accounts(target.instance, target.org);
    const customer = await provider.current(target);
    if (
      !account ||
      !customer ||
      customer.ownerId !== grant.ownerUserId ||
      customer.state !== "active"
    )
      throw Error("FORBIDDEN");
    const { items } = await this.broker.call<IAM.ListOrganizationStatesResult>(
      "iam.listOrganizationStates",
      { organizationId: target.org },
    );
    const org = items[0];
    const due = customer.charges.filter((c) => c.status === "due");
    if (
      !org ||
      org.ownerUserId !== grant.ownerUserId ||
      org.lifecycle !== "ACTIVE" ||
      !org.holds.some((h) => h.active && h.source === "BILLING") ||
      org.holds.some((h) => h.active && h.source === "OPERATOR") ||
      due.some((c) => classify(c, account.history, org) !== "valid")
    )
      throw Error("FORBIDDEN");
    return {
      grant,
      provider,
      target,
      chargeIds: due.map((c) => c.id),
      amountMinor: due.reduce((sum, c) => sum + c.amountMinor, 0),
    };
  }

  @Action("recoveryBalance", { readOnly: true, allowCaller: iam })
  async recoveryBalance(
    request: IAM.RecoveryRequest,
    call: BrokerCallContext,
  ): Promise<IAM.OutstandingBalance> {
    const { amountMinor } = await this.authorize(request, call, "balance");
    return { amountMinor, currency: "USD" };
  }

  @Action("recoveryPayment", { allowCaller: iam })
  async recoveryPayment(
    request: IAM.RecoveryRequest,
    call: BrokerCallContext,
  ): Promise<IAM.PaymentSession> {
    const { grant, provider, target, chargeIds, amountMinor } = await this.authorize(
      request,
      call,
      "payment",
    );
    if (!grant.commandKey || amountMinor <= 0) throw Error("FORBIDDEN");
    const { url } = await provider.issue(
      target,
      grant.ownerUserId,
      "payment",
      grant.commandKey,
      chargeIds,
    );
    return { purpose: "payment", url };
  }
}
