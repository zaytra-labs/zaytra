import { Injectable } from "@nestjs/common";
import {
  eventWorkflowContext,
  type WorkflowExecutionContext,
  BrokerWorkflows,
  DBOS,
  InjectBroker,
  ServiceBroker,
  Workflow,
} from "@zaytra/service-runtime";
import { emitPlatformEvent } from "@zaytra/service-runtime/platform";
import { sql } from "drizzle-orm";
import { Kernel } from "../kernel/Kernel.js";
import { TransactionalStep } from "./IamTransactionalStep.js";

interface Input {
  applicationId: string;
  applicationUserId: string;
  organizationId: string;
  sessionId: string;
}
type Confirmation = {
  id: string;
  applicationId: string;
  applicationUserId: string;
  organizationId: string;
  policyRevision: number;
  completedAt: string;
};

@Injectable()
export class ApplicationRegistrationCompletedWorkflow extends BrokerWorkflows<Input, void> {
  constructor(@InjectBroker("iam") broker: ServiceBroker) {
    super(broker);
  }
  get transactionKernel() {
    return Kernel.getInstance();
  }

  @Workflow("applicationRegistrationCompleted")
  async run(input: Input, workflowContext?: WorkflowExecutionContext): Promise<void> {
    const confirmation = await this.confirm(input);
    if (!confirmation) return;
    await emitPlatformEvent(
      this.broker,
      {
        eventType: "applicationRegistrationCompleted",
        payload: confirmation,
        context: { organizationId: confirmation.organizationId },
        subject: { type: "applicationUser", id: confirmation.applicationUserId },
        emitKey: `application-registration:${confirmation.id}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitRegistration",
        callId: confirmation.id,
      },
      { workflowContext: eventWorkflowContext(confirmation.organizationId, workflowContext) },
    );
  }

  @TransactionalStep()
  private async confirm(input: Input): Promise<Confirmation | null> {
    const db = this.transactionKernel.repository.txManager.getConnection();
    await db.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.applicationId + ":registration:" + input.applicationUserId}, 0))`,
    );
    const previous = (
      await db.execute<Confirmation>(
        sql`SELECT id, application_id AS "applicationId", application_user_id AS "applicationUserId", organization_id AS "organizationId", policy_revision AS "policyRevision", completed_at::text AS "completedAt" FROM iam.application_registration_confirmation WHERE application_id = ${input.applicationId} AND application_user_id = ${input.applicationUserId} AND organization_id = ${input.organizationId}`,
      )
    ).rows;
    if (previous[0]) return previous[0];
    const proof = (
      await db.execute<{ revision: number; completedAt: string }>(sql`
      SELECT c.revision, s.created_at::text AS "completedAt" FROM iam.application_session s
      JOIN iam.application_user u ON u.id = s.user_id AND u.application_id = s.application_id
      JOIN iam.application a ON a.id = s.application_id
      JOIN iam.application_auth_configuration c ON c.application_id = a.id
      WHERE s.id = ${input.sessionId} AND s.application_id = ${input.applicationId} AND s.user_id = ${input.applicationUserId}
        AND a.organization_id = ${input.organizationId} AND u.status = 'active' AND c.realm_enabled
        AND (NOT c.email_verification_required OR u.email_verified OR (u.synthetic_email AND u.phone_number_verified))
    `)
    ).rows;
    if (!proof[0]) return null;
    const rows = (
      await db.execute<Confirmation>(
        sql`INSERT INTO iam.application_registration_confirmation (application_id, application_user_id, organization_id, policy_revision, completed_at) VALUES (${input.applicationId}, ${input.applicationUserId}, ${input.organizationId}, ${proof[0].revision}, ${proof[0].completedAt}) RETURNING id, application_id AS "applicationId", application_user_id AS "applicationUserId", organization_id AS "organizationId", policy_revision AS "policyRevision", completed_at::text AS "completedAt"`,
      )
    ).rows;
    return rows[0]!;
  }
}
