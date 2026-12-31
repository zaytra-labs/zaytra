import {
  addMilliseconds,
  epochMicroseconds,
  fromEpochMilliseconds,
  instantParam,
  pgInstant,
} from "@zaytra/drizzle-query";
import { createHash, randomUUID } from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { metrics } from "@opentelemetry/api";
import { sql } from "drizzle-orm";
import { serviceHasRole } from "@zaytra/service-config";
import { AuthorizationError, InjectBroker, type ServiceBroker } from "@zaytra/service-runtime";
import type { AppInstallationContextProvider, AppWorkflowInvocation } from "@zaytra/app-sdk";
import { Repository } from "../repositories/Repository.js";
import { AppsRuntimeHost } from "./AppsRuntimeHost.js";
import { AppBrokerFacadeFactory } from "./AppBrokerFacadeFactory.js";
import { APP_INSTALLATION_CONTEXT_PROVIDER } from "./AppInstallationContextProvider.js";
import { APP_SCHEDULE_WORKFLOW_ID_PREFIX } from "./AppScheduleOutcomeStore.js";

interface ScheduleRow extends Record<string, unknown> {
  installation_id: string;
  organization_id: string;
  project_id: string;
  name: string;
  workflow: string;
  app_code: string;
  installed_version: string;
  interval_ms: string;
  generation: number;
  next_run_at: string;
  in_flight_workflow_id: string | null;
  scheduled_for: string | null;
  launch_generation: number | null;
  launch_version: string | null;
  launch_workflow: string | null;
  accepted_at: string | null;
  /** Not read from the row: claim assigns a fresh token before writing it. */
  lease_token: string;
}

const APP_SCHEDULE_OUTCOME_MISSING = "APP_SCHEDULE_OUTCOME_MISSING";
/** Lower bound of the outcome deadline, so short periods still leave room for a slow launch. */
const MIN_OUTCOME_DEADLINE_MS = 5 * 60_000;

const scheduleOutcomeMissing = metrics
  .getMeter("zaytra-apps-schedules")
  .createCounter("zaytra.apps.schedule.outcome_missing", {
    description:
      "An accepted App schedule run did not record an outcome by the deadline and was treated as lost.",
  });

/**
 * How long an accepted launch may run before it is treated as lost: three periods, at least five
 * minutes. A late outcome of a lost launch no longer matches the row and changes nothing.
 */
function outcomeDeadlineMs(row: ScheduleRow): number {
  return Math.max(3 * Number(row.interval_ms), MIN_OUTCOME_DEADLINE_MS);
}

/**
 * The committed launch record is retried with the same DBOS ID after acknowledgement loss. An
 * accepted launch is released by AppWorkflowActivation when it ends; DBOS history is not read.
 */
@Injectable()
export class AppScheduleDispatcher {
  private readonly logger = new Logger(AppScheduleDispatcher.name);
  constructor(
    @Inject(Repository) private readonly repository: Repository,
    @Inject(AppsRuntimeHost) private readonly runtimeHost: AppsRuntimeHost,
    @Inject(AppBrokerFacadeFactory) private readonly registrations: AppBrokerFacadeFactory,
    @InjectBroker("apps") private readonly broker: ServiceBroker,
    @Inject(APP_INSTALLATION_CONTEXT_PROVIDER)
    private readonly installations: AppInstallationContextProvider,
  ) {}

  @Cron("0 * * * * *")
  async dispatch(): Promise<void> {
    if (!serviceHasRole("apps", "scheduler") || !this.runtimeHost.isReady()) {
      return;
    }
    await this.synchronize();
    const deadline = Date.now() + 50_000;
    for (let count = 0; count < 100 && Date.now() < deadline; count++) {
      const row = await this.claim();
      if (!row) {
        break;
      }
      await this.dispatchClaim(row);
    }
  }

  private async dispatchClaim(row: ScheduleRow) {
    try {
      await this.deliver(row);
    } catch (error) {
      if (
        error instanceof AuthorizationError &&
        error.errors.some((e) => e.code === "TENANT_SUSPENDED")
      ) {
        await this.skip(row);
        return;
      }
      // Provider errors and durable input must not reach logs.
      this.logger.warn("APP_SCHEDULE_DISPATCH_FAILED");
      await this.release(row, "APP_SCHEDULE_DISPATCH_FAILED");
    }
  }

  private async synchronize(): Promise<void> {
    const schedules = this.registrations.listSchedules();
    const declared = schedules.map(({ appCode, name }) => `${appCode}.${name}`);
    await this.repository.db.execute(sql`
      UPDATE apps.app_installation_schedules s SET paused = true
      FROM apps.app_installations i WHERE s.installation_id = i.id AND NOT s.paused
        AND (i.status <> 'ACTIVE' OR NOT ((i.app_code || '.' || s.name) = ANY(
          ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(declared)}::jsonb))
        )))
    `);
    if (schedules.length === 0) {
      return;
    }
    const definitions = schedules.map(({ appCode, name, definition }) => ({
      app_code: appCode,
      name,
      workflow: `apps.${appCode}.${definition.workflow}`,
      interval_ms: definition.intervalMs,
    }));
    // One statement for every declared schedule; unchanged active rows are skipped by the
    // DO UPDATE predicate so the minute tick does not rewrite them.
    await this.repository.db.execute(sql`
      INSERT INTO apps.app_installation_schedules AS s
        (installation_id, organization_id, project_id, name, workflow, interval_ms, activation_marker)
      SELECT i.id, i.organization_id, i.project_id, d.name, d.workflow, d.interval_ms,
        coalesce(to_char(coalesce(i.suspended_at,i.installed_at) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), '')
      FROM jsonb_to_recordset(${JSON.stringify(definitions)}::jsonb)
        AS d(app_code text, name text, workflow text, interval_ms bigint)
      JOIN apps.app_installations i ON i.app_code = d.app_code AND i.status = 'ACTIVE'
      ON CONFLICT (installation_id, name) DO UPDATE SET
        workflow = excluded.workflow, interval_ms = excluded.interval_ms, paused = false,
        next_run_at = CASE
          WHEN s.paused OR s.activation_marker <> excluded.activation_marker
            THEN now() ELSE s.next_run_at END,
        generation = s.generation + CASE
          WHEN s.paused OR s.activation_marker <> excluded.activation_marker THEN 1 ELSE 0 END,
        activation_marker = excluded.activation_marker
      WHERE s.last_skip_reason IS DISTINCT FROM 'TENANT_PURGED' AND (s.paused
        OR s.workflow IS DISTINCT FROM excluded.workflow
        OR s.interval_ms IS DISTINCT FROM excluded.interval_ms
        OR s.activation_marker IS DISTINCT FROM excluded.activation_marker)
    `);
  }

  private async claim(): Promise<ScheduleRow | undefined> {
    return this.repository.txManager.run(async () => {
      const rows = await this.repository.db.execute<ScheduleRow>(sql`
        SELECT s.installation_id, s.organization_id, s.project_id, s.name, s.workflow, s.interval_ms,
          s.generation, s.next_run_at, s.in_flight_workflow_id, s.scheduled_for,
          s.launch_generation, s.launch_version, s.launch_workflow, s.accepted_at,
          i.app_code, i.installed_version
        FROM apps.app_installation_schedules s
        JOIN apps.app_installations i ON i.id = s.installation_id
        WHERE i.status = 'ACTIVE' AND NOT s.paused
          AND (s.lease_until IS NULL OR s.lease_until <= now())
          AND (s.in_flight_workflow_id IS NOT NULL OR s.next_run_at <= now())
        ORDER BY coalesce(s.lease_until, s.next_run_at), s.installation_id, s.name
        LIMIT 1 FOR UPDATE OF s SKIP LOCKED
      `);
      const row = rows.rows[0];
      if (!row) {
        return undefined;
      }
      row.lease_token = randomUUID();
      if (!row.in_flight_workflow_id) {
        const interval = Number(row.interval_ms);
        // A newly activated schedule cannot have been due before its activation.
        const due = pgInstant(row.next_run_at);
        const slot = fromEpochMilliseconds(Math.floor(Date.now() / interval) * interval);
        row.scheduled_for = due > slot ? due : slot;
        row.next_run_at = addMilliseconds(row.scheduled_for, interval);
        // Keep the numeric millisecond identity while retaining the exact launch time.
        const scheduled = Number(epochMicroseconds(row.scheduled_for) / 1000n);
        row.launch_generation = row.generation;
        row.launch_version = row.installed_version;
        row.launch_workflow = row.workflow;
        row.in_flight_workflow_id = `${APP_SCHEDULE_WORKFLOW_ID_PREFIX}${createHash("sha256")
          .update(JSON.stringify([row.installation_id, row.name, row.generation, scheduled]))
          .digest("hex")}`;
      }
      await this.repository.db.execute(sql`
        UPDATE apps.app_installation_schedules SET
          in_flight_workflow_id = ${row.in_flight_workflow_id},
          scheduled_for = ${instantParam(row.scheduled_for)}, launch_generation = ${row.launch_generation},
          launch_version = ${row.launch_version}, launch_workflow = ${row.launch_workflow}, next_run_at = ${instantParam(pgInstant(row.next_run_at))},
          lease_token = ${row.lease_token}, lease_until = now() + interval '2 minutes'
        WHERE installation_id = ${row.installation_id} AND name = ${row.name}
      `);
      return row;
    });
  }

  private async deliver(row: ScheduleRow): Promise<void> {
    const workflowId = row.in_flight_workflow_id!;
    if (row.accepted_at) {
      // The launch releases the row itself when it ends (AppWorkflowActivation); finished DBOS
      // history is not kept, so it is never consulted here. Reaching this point means the lease
      // set at acceptance ran out without an outcome: the launch is treated as lost.
      this.logger.warn(
        {
          installationId: row.installation_id,
          schedule: row.name,
          workflowId,
          acceptedAt: pgInstant(row.accepted_at),
        },
        APP_SCHEDULE_OUTCOME_MISSING,
      );
      scheduleOutcomeMissing.add(1, { appCode: row.app_code, schedule: row.name });
      await this.repository.db.execute(sql`
        UPDATE apps.app_installation_schedules SET in_flight_workflow_id = NULL,
          accepted_at = NULL, lease_until = now(), lease_token = NULL,
          last_error_code = ${APP_SCHEDULE_OUTCOME_MISSING}
        WHERE installation_id = ${row.installation_id} AND name = ${row.name}
          AND lease_token = ${row.lease_token} AND in_flight_workflow_id = ${workflowId}
      `);
      return;
    }
    const context = await this.installations.resolve({
      appCode: row.app_code,
      installationId: row.installation_id,
    });
    const invocation: AppWorkflowInvocation<{ scheduledFor: string; scheduleGeneration: number }> =
      {
        context: {
          schemaVersion: 1,
          appCode: context.appCode,
          appVersion: context.appVersion,
          organizationId: context.organizationId,
          projectId: context.projectId,
          installationId: context.installationId,
          actor: { type: "SYSTEM" },
        },
        input: {
          scheduledFor: pgInstant(row.scheduled_for),
          scheduleGeneration: row.launch_generation!,
        },
      };
    const started = await this.broker.startWorkflow(
      row.launch_workflow!,
      invocation,
      {
        source: "content",
        organizationId: context.organizationId,
        resourceId: `${row.installation_id}:${row.name}`,
        operation: "schedule",
        content: invocation.input,
      },
      {
        workflowContext: {
          scope: {
            kind: "organization",
            organizationId: row.organization_id,
            projectId: row.project_id,
          },
        },
        workflowId,
        scheduledFor: invocation.input.scheduledFor,
      },
    );
    if (started.workflowId !== workflowId) {
      // Only the launch with the saved ID releases the row; any other ID would leave it to expire.
      this.logger.warn(
        {
          installationId: row.installation_id,
          schedule: row.name,
          workflowId,
          started: started.workflowId,
        },
        "APP_SCHEDULE_WORKFLOW_ID_MISMATCH",
      );
    }
    // The row stays untouched until the launch records its outcome or the outcome deadline passes.
    // A launch that already finished has cleared in_flight_workflow_id: only the lease is dropped.
    await this.repository.db.execute(sql`
      UPDATE apps.app_installation_schedules SET lease_token = NULL,
        accepted_at = CASE WHEN in_flight_workflow_id = ${workflowId} THEN now() ELSE accepted_at END,
        lease_until = CASE WHEN in_flight_workflow_id = ${workflowId}
          THEN now() + ${outcomeDeadlineMs(row)}::double precision * interval '1 millisecond'
          ELSE now() END,
        last_error_code = CASE WHEN in_flight_workflow_id = ${workflowId}
          THEN NULL ELSE last_error_code END
      WHERE installation_id = ${row.installation_id} AND name = ${row.name} AND lease_token = ${row.lease_token}
    `);
  }

  // The claim already advanced next_run_at. Fence late rejections against
  // both the lease and the run, and keep the last real outcome intact.
  private async skip(row: ScheduleRow): Promise<void> {
    // An unavailable status is not a tombstone. Keep retrying future occurrences.
    const purged = await this.broker
      .call<boolean>("iam.isProjectPurged", {
        organizationId: row.organization_id,
        projectId: row.project_id,
      })
      .catch(() => false);
    await this.repository.db.execute(sql`
      UPDATE apps.app_installation_schedules SET
        last_skipped_for = scheduled_for, paused = paused OR ${purged === true},
        last_skip_reason = ${purged === true ? "TENANT_PURGED" : "TENANT_SUSPENDED"},
        skipped_count = skipped_count + 1,
        in_flight_workflow_id = NULL, scheduled_for = NULL, launch_generation = NULL,
        launch_version = NULL, launch_workflow = NULL, lease_token = NULL, lease_until = NULL
      WHERE installation_id = ${row.installation_id} AND name = ${row.name}
        AND lease_token = ${row.lease_token} AND in_flight_workflow_id = ${row.in_flight_workflow_id}
        AND accepted_at IS NULL
    `);
  }

  private async release(row: ScheduleRow, error: string | null): Promise<void> {
    await this.repository.db.execute(sql`
      UPDATE apps.app_installation_schedules SET lease_token = NULL,
        lease_until = date_trunc('minute', now()) + interval '1 minute', last_error_code = ${error}
      WHERE installation_id = ${row.installation_id} AND name = ${row.name} AND lease_token = ${row.lease_token}
    `);
  }
}
