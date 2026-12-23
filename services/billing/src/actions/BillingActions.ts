import type { IAM } from "@zaytra/broker-contracts";
import { ServiceActions, runtimeOf } from "@zaytra/service-framework";
import { Action, type BrokerCallContext } from "@zaytra/service-runtime";
import { subscriptions } from "../lifecycle.js";
import { randomBytes } from "node:crypto";
import { outstanding } from "../recovery.js";
import { billing } from "../billing.js";
import { store } from "../context.js";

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
    if (!iam(call) || request.operation !== operation) {
      throw Error("FORBIDDEN");
    }
    const grant = await this.broker.call<IAM.RecoveryAuthorization | null>(
      "iam.authorizeBillingRecovery",
      request,
    );
    if (!grant) {
      throw Error("FORBIDDEN");
    }
    return grant;
  }

  @Action("recoveryBalance", { readOnly: true, allowCaller: iam })
  async recoveryBalance(
    request: IAM.RecoveryRequest,
    call: BrokerCallContext,
  ): Promise<IAM.OutstandingBalance> {
    const { organizationId, ownerUserId } = await this.authorize(request, call, "balance");
    const { debt } = await outstanding(runtimeOf(this), organizationId, ownerUserId);
    return { amountMinor: debt.amountMinor, currency: debt.currency };
  }

  @Action("recoveryPayment", { allowCaller: iam })
  async recoveryPayment(
    request: IAM.RecoveryRequest,
    call: BrokerCallContext,
  ): Promise<IAM.PaymentSession> {
    const runtime = runtimeOf(this);
    const grant = await this.authorize(request, call, "payment");
    if (!grant.commandKey) {
      throw Error("FORBIDDEN");
    }
    const { organizationId, ownerUserId } = grant;
    const { debt, digest } = await outstanding(runtime, organizationId, ownerUserId);
    if (!debt.url) {
      throw Error("Payment URL unavailable");
    }
    const token = randomBytes(32).toString("base64url");
    await store(runtime).issue(token, organizationId, ownerUserId, digest);
    const url = new URL("/billing/recovery/" + token, billing(runtime).config.returnUrl);
    return { purpose: "payment", url: url.href };
  }
}
