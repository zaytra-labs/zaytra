import { createHash } from "node:crypto";
import {
  consoleLogger,
  KernelError,
  reportSecuritySignal,
  type ServiceBroker,
} from "@zaytra/service-runtime";
import { iamTransactions, type Database } from "../db/database.js";
import type {
  ApplicationAuthAuditPort,
  ApplicationAuthAuditEvent,
} from "../../services/ApplicationAuthAuditService.js";
import type {
  ApplicationAuthAdminAuditPort,
  ApplicationAuthAdminAuditRecord,
  ApplicationAuthAdminCommand,
} from "../../services/ApplicationAuthAdminAuditPort.js";
import { transactionReference } from "./securityTransaction.js";

const transportCodes = new Set([
  "BROKER_TRANSPORT_ERROR",
  "BROKER_DEADLINE_EXCEEDED",
  "BROKER_UNAVAILABLE",
  "BROKER_HTTP_ERROR",
  "IAM_AUDIT_DEADLINE",
]);
const refusalCodes = new Set([
  "BROKER_ROUTE_ERROR",
  "BROKER_PROTOCOL_ERROR",
  "BROKER_INTERNAL_ERROR",
  "FORBIDDEN",
  "IAM_AUDIT_INVALID",
  "IAM_AUDIT_FORBIDDEN",
  "IAM_AUDIT_CONFLICT",
  "IAM_AUDIT_ATTEMPT_MISMATCH",
  "IAM_AUDIT_MISSING_RECEIPT",
]);

// Never serialize the exception. It can contain SQL parameters or provider data.
function failureCode(error: unknown) {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  if (typeof code === "string" && (transportCodes.has(code) || refusalCodes.has(code))) {
    return code;
  }
  return "IAM_AUDIT_UNAVAILABLE";
}

function administration(
  record: ApplicationAuthAdminAuditRecord | ApplicationAuthAdminCommand,
  instanceId: string,
) {
  // A malformed target or an incoming request ID may contain arbitrary text.
  const reference = (kind: string, value: string) =>
    createHash("sha256")
      .update(JSON.stringify([instanceId, kind, value]))
      .digest("hex");
  const { recordId, requestId, actorId, targetId, outcome, reasonCategory, ...fields } = record;
  const pending =
    !("commandAttemptId" in record) &&
    outcome === "success" &&
    record.action !== "provider_validate";
  return {
    ...fields,
    eventId: recordId,
    phase: "administration",
    outcome: pending ? "pending" : outcome,
    reasonCategory: pending ? "pending" : reasonCategory,
    actorId: actorId ? reference("actor", actorId) : null,
    requestId: reference("request", requestId),
    ...(targetId ? { targetId: reference("target", targetId) } : {}),
  };
}

export class BrokerApplicationAuthAuditAdapter
  implements ApplicationAuthAuditPort, ApplicationAuthAdminAuditPort
{
  constructor(
    private readonly broker: Pick<ServiceBroker, "call">,
    private readonly db: Database,
    private readonly instanceId: string,
  ) {}

  async assertReady() {
    const receipt = await this.broker.call<{ instanceId: string; ready: boolean }>(
      "audit.iamSecurityReady",
      { instanceId: this.instanceId },
      { deadline: Date.now() + 2500 },
    );
    if (receipt?.instanceId !== this.instanceId || receipt.ready !== true) {
      throw new Error("Audit service is not ready");
    }
  }

  async append(
    input:
      ApplicationAuthAuditEvent | ApplicationAuthAdminAuditRecord | ApplicationAuthAdminCommand,
    tx?: Database,
  ) {
    const admin = "recordId" in input;
    const event = admin ? administration(input, this.instanceId) : input;
    let transaction;
    if (event.outcome === "pending") {
      const current = iamTransactions(this.db).getCurrent();
      if (!current || (!admin && tx !== current)) {
        throw new Error("Missing IAM transaction");
      }
      transaction = await transactionReference(current);
    }
    const payload = {
      instanceId: this.instanceId,
      event: transaction ? { ...event, transaction } : event,
    };
    // A lost response can follow a committed append. Retry only transient
    // transport failures, reusing the exact payload and one total budget.
    const deadline = Date.now() + 3000;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const ack = await this.broker.call<{ instanceId: string; eventId: string }>(
          "audit.recordIamSecurity",
          payload,
          { deadline: Math.min(deadline, Date.now() + 1500) },
        );
        if (ack?.instanceId !== this.instanceId || ack.eventId !== event.eventId) {
          throw new KernelError("Missing Audit receipt", "IAM_AUDIT_MISSING_RECEIPT");
        }
        reportSecuritySignal({
          kind: "iam_audit_append",
          phase: event.phase,
          outcome: "success",
        });
        return;
      } catch (error) {
        const code = failureCode(error);
        const retry = attempt === 1 && transportCodes.has(code) && Date.now() < deadline;
        consoleLogger.error({ code, attempt, retry }, "Audit receipt failed");
        if (!retry) {
          reportSecuritySignal({
            kind: "iam_audit_append",
            phase: event.phase,
            outcome: "system_error",
          });
          throw new KernelError(
            "Audit service unavailable",
            admin ? "ADMIN_AUDIT_UNAVAILABLE" : "IAM_AUDIT_UNAVAILABLE",
          );
        }
      }
    }
  }
}
