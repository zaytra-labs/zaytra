import { eventScope, type EventScope } from "@zaytra/event-contracts";
import {
  AUDIT_FACT,
  auditRecordDigest,
  projectAuditFact,
  type AuditFactPayload,
} from "@zaytra/event-contracts/platform";
import { and, eq, inArray, isNotNull, lt, or, sql } from "drizzle-orm";
import { Transactional, TransactionManager, type DrizzleDataSource } from "@zaytra/service-runtime";
import type { DomainEvent, EventDeliveryStatus } from "@zaytra/event-contracts";
import type { Database } from "../infrastructure/db/database.js";
import {
  DOMAIN_EVENTS_DISPATCH_POSITION_SEQ,
  domainEvents,
  type DomainEventRecord,
} from "./models/domainEvents.js";
import { eventPublications, eventSubjectCounters } from "./models/publications.js";
import { deadLetterQueue } from "./models/deadLetterQueue.js";
import { eventDeliveryOutcomes } from "./models/eventDeliveryOutcomes.js";
import { computePayloadHash } from "../utils/hash.js";
import { resolveEventSnapshots, type EventReference } from "../workflows/EventSnapshot.js";
import {
  CLAIMED_STALE_AFTER_MS,
  DISPATCH_PAGE_SIZE,
  DISPATCH_WINDOW,
  DISPATCHING_STALE_AFTER_MS,
} from "../workflows/EventDispatchPolicy.js";
import type { EventDeliveryResult } from "../workflows/EventDeliveryWorkflow.js";

export interface RepositoryConfig {
  instanceId: string;
  db: Database;
  dbosDataSource: DrizzleDataSource<Database>;
}

export interface AddToDLQParams {
  eventId: string;
  eventType: string;
  scope: EventScope;
  correlationId?: string;
  handler: { service: string; action: string };
  error: string;
  errorCode?: string;
  attempts: number;
  dbosWorkflowId?: string;
  dbosStepName?: string;
}

/** Outcome of the transactional accept step of `events.dispatchPage`. */
export type DispatchPageAcceptance =
  | { kind: "blocked"; ownerPageId: string }
  | { kind: "windowFull" }
  | { kind: "empty" }
  | { kind: "claimed"; records: DomainEventRecord[] };

export interface SettlePageParams {
  scope: EventScope;
  pageId: string;
  /** Delivery workflows of the page; their recorded outcomes are consumed by the settlement. */
  deliveryWorkflowIds: readonly string[];
  dispatched: readonly string[];
  failed: readonly string[];
  failures: readonly AddToDLQParams[];
}

export interface DispatchHealthSnapshot {
  oldestUnfinishedSeconds: number;
  auditFailed: number;
  auditOldestPendingSeconds: number;
  staleClaimed: number;
  staleDispatching: number;
  scopesWithFullWindow: number;
  outcomeUnknownDeadLetters: number;
}

export class Repository {
  /** Read-only immutable snapshot hydration, intentionally not a DBOS checkpoint. */
  async readDeliverySnapshots(refs: readonly EventReference[]): Promise<DomainEvent[]> {
    const first = refs[0];
    if (!first) {
      throw new Error("Event snapshot references are required");
    }
    if (
      refs.some(
        (ref) =>
          ref.context.organizationId !== first.context.organizationId ||
          ref.context.instanceId !== first.context.instanceId,
      )
    ) {
      throw new Error("Event snapshots must belong to one scope");
    }
    const records = await this.connection
      .select()
      .from(domainEvents)
      .where(
        and(
          inScope(domainEvents, eventScope(first.context)),
          inArray(
            domainEvents.eventId,
            refs.map((ref) => ref.eventId),
          ),
        ),
      );
    return resolveEventSnapshots(refs, records);
  }

  public readonly txManager: TransactionManager<Database>;

  constructor(
    private readonly db: Database,
    txManager: TransactionManager<Database>,
    public readonly dbosDataSource: DrizzleDataSource<Database>,
    private readonly instanceId: string,
  ) {
    this.txManager = txManager;
  }

  static async create(config: RepositoryConfig): Promise<Repository> {
    const txManager = new TransactionManager(config.db);
    return new Repository(config.db, txManager, config.dbosDataSource, config.instanceId);
  }

  get connection(): Database {
    return this.txManager.getConnection() as Database;
  }

  async close(): Promise<void> {
    // Connection pool managed by DatabaseModule.
  }

  @Transactional()
  async persistPendingEvent(event: DomainEvent, facts: readonly DomainEvent[] = []) {
    const receipt = await this.persistPublication(event);
    for (const fact of facts) {
      await this.persistPublication(fact);
    }
    return receipt;
  }

  private async persistPublication(
    event: DomainEvent,
  ): Promise<{ eventId: string; timestamp: string; eventSequence: number }> {
    const realTimestamp = new Date();
    const payloadHash = computePayloadHash(event.payload);

    if (!payloadHash) {
      throw new Error("Event payload is required");
    }

    await this.connection.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${this.sequenceLockKey(event)}, 0))`,
    );

    const scope = eventScope(event.context);
    // A changed scope produces another event ID. Keep the logical key across cleanup too.
    const publicationKey = event.parentWorkflowId
      ? computePayloadHash([
          event.source,
          event.eventType,
          event.eventType === AUDIT_FACT ? null : event.parentWorkflowId,
          event.emitKey,
        ])
      : null;
    const fingerprint = computePayloadHash({
      ...scope,
      subject: event.subject,
      actor: event.actor,
      source: event.source,
      eventType: event.eventType,
      payloadHash,
    });
    const [existing] = await this.connection
      .select()
      .from(eventPublications)
      .where(
        or(
          eq(eventPublications.eventId, event.eventId),
          publicationKey ? eq(eventPublications.publicationKey, publicationKey) : undefined,
        ),
      );
    if (existing) {
      if (existing.eventId !== event.eventId || existing.fingerprint !== fingerprint) {
        throw new Error("Conflicting immutable publication");
      }
      return {
        eventId: event.eventId,
        timestamp: toISOString(existing.publishedAt),
        eventSequence: existing.eventSequence,
      };
    }
    const [counter] = await this.connection
      .insert(eventSubjectCounters)
      .values({
        ...scope,
        subjectType: event.subject.type,
        subjectId: event.subject.id,
        lastNumber: 1,
      })
      .onConflictDoUpdate({
        target: [
          eventSubjectCounters.scopeType,
          eventSubjectCounters.scopeId,
          eventSubjectCounters.subjectType,
          eventSubjectCounters.subjectId,
        ],
        set: { lastNumber: sql`${eventSubjectCounters.lastNumber}+1` },
      })
      .returning({ lastNumber: eventSubjectCounters.lastNumber });
    const eventSequence = counter!.lastNumber;
    let auditReceipt: (typeof eventPublications.$inferInsert)["auditReceipt"];
    if (event.eventType === AUDIT_FACT) {
      if (
        !this.instanceId ||
        (event.context.instanceId && event.context.instanceId !== this.instanceId)
      ) {
        throw new Error("Unbound audit publication");
      }
      // Use exactly the actor and time that the transport snapshot will deliver.
      const fact = projectAuditFact({
        ...(event as DomainEvent<typeof AUDIT_FACT, AuditFactPayload>),
        actor: event.actor ?? { type: "service" },
        eventSequence,
        timestamp: realTimestamp.toISOString(),
      });
      auditReceipt = {
        instanceId: this.instanceId,
        source: event.source,
        occurredAt: new Date(fact.applications[0]?.appliedAt ?? fact.occurredAt).toISOString(),
        digest: auditRecordDigest(fact),
      };
    }
    const accepted = await this.connection
      .insert(eventPublications)
      .values({
        eventId: event.eventId,
        publicationKey,
        fingerprint: fingerprint!,
        auditReceipt,
        publishedAt: realTimestamp,
        eventSequence,
      })
      .onConflictDoNothing()
      .returning({ id: eventPublications.eventId });
    // Different scopes use distinct sequence locks but still share the publication key.
    if (!accepted.length) {
      throw new Error("Conflicting immutable publication");
    }

    await this.connection.insert(domainEvents).values({
      eventId: event.eventId,
      eventType: event.eventType,
      eventSequence,
      source: event.source,
      timestamp: realTimestamp,
      ...scope,
      userId: event.context.userId,
      correlationId: event.context.correlationId,
      causationId: event.context.causationId,
      causation: event.context.causation,
      emitKey: event.emitKey,
      parentWorkflowId: event.parentWorkflowId,
      payload: event.payload,
      payloadHash,
      status: "pending",
      // Taken after the subject lock: if eventSequence k+1 is visible to a page, k is committed
      // and has a smaller position, whatever order the two transactions started in.
      dispatchPosition: sql`nextval(${DOMAIN_EVENTS_DISPATCH_POSITION_SEQ}::regclass)`,
      subjectType: event.subject.type,
      subjectId: event.subject.id,
      actorType: event.actor?.type ?? "service",
      actorId: event.actor?.id,
    });

    return { eventId: event.eventId, timestamp: realTimestamp.toISOString(), eventSequence };
  }

  /**
   * Accepts the next page of a scope. Runs inside the transactional step of
   * `events.dispatchPage`, so the status change and the DBOS checkpoint commit together.
   */
  async acceptDispatchPage(scope: EventScope, pageId: string): Promise<DispatchPageAcceptance> {
    // Serializes accepts of one scope: two pages must never own claimed rows at once.
    await this.connection.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`domain_events_dispatch:v1:${scope.scopeType}:${scope.scopeId}`}, 0))`,
    );
    const [owner] = await this.connection
      .select({ lockedBy: domainEvents.lockedBy })
      .from(domainEvents)
      .where(
        and(
          inScope(domainEvents, scope),
          eq(domainEvents.status, "claimed"),
          sql`${domainEvents.lockedBy} IS DISTINCT FROM ${pageId}`,
        ),
      )
      .limit(1);
    if (owner) {
      return { kind: "blocked", ownerPageId: owner.lockedBy ?? "" };
    }

    const [window] = await this.connection
      .select({ inFlight: sql<number>`count(*)::int` })
      .from(domainEvents)
      .where(
        and(inScope(domainEvents, scope), inArray(domainEvents.status, ["claimed", "dispatching"])),
      );
    const budget = DISPATCH_WINDOW - Number(window?.inFlight ?? 0);
    if (budget <= 0) {
      return { kind: "windowFull" };
    }

    // No cursor: the next page is found by status, so a row committed late with a smaller
    // position is still accepted by a later page.
    const selected = this.connection.$with("selected_events").as(
      this.connection
        .select({ eventId: domainEvents.eventId })
        .from(domainEvents)
        .where(and(inScope(domainEvents, scope), eq(domainEvents.status, "pending")))
        .orderBy(domainEvents.dispatchPosition)
        .limit(Math.min(DISPATCH_PAGE_SIZE, budget))
        .for("update", { skipLocked: true }),
    );
    const records = await this.connection
      .with(selected)
      .update(domainEvents)
      .set({
        status: "claimed",
        lockedBy: pageId,
        dispatchStartedAt: sql`NOW()`,
        dispatchCompletedAt: null,
        updatedAt: new Date(),
      })
      .where(
        inArray(
          domainEvents.eventId,
          this.connection.select({ eventId: selected.eventId }).from(selected),
        ),
      )
      .returning();
    if (!records.length) {
      return { kind: "empty" };
    }
    // UPDATE RETURNING has no ordering guarantee; restore the page order.
    records.sort((a, b) => a.dispatchPosition - b.dispatchPosition);
    return { kind: "claimed", records };
  }

  /**
   * Marks page rows after all deliveries are enqueued. The `claimed` condition keeps a result
   * that a fast `settlePage` already wrote; rows without subscribers are finalized only here.
   */
  async markPageDispatching(params: {
    scope: EventScope;
    pageId: string;
    delivered: readonly string[];
    unsubscribed: readonly string[];
  }): Promise<void> {
    const owned = (eventIds: readonly string[]) =>
      and(
        inScope(domainEvents, params.scope),
        inArray(domainEvents.eventId, [...eventIds]),
        eq(domainEvents.status, "claimed"),
        eq(domainEvents.lockedBy, params.pageId),
      );
    if (params.delivered.length) {
      await this.connection
        .update(domainEvents)
        .set({ status: "dispatching", updatedAt: new Date() })
        .where(owned(params.delivered));
    }
    if (params.unsubscribed.length) {
      await this.connection
        .update(domainEvents)
        .set({ status: "dispatched", dispatchCompletedAt: new Date(), updatedAt: new Date() })
        .where(owned(params.unsubscribed));
    }
  }

  /** Writes the outcome of one page's deliveries: only rows owned by that page change. */
  async settlePage(params: SettlePageParams): Promise<void> {
    const owned = (eventIds: readonly string[]) =>
      and(
        inScope(domainEvents, params.scope),
        inArray(domainEvents.eventId, [...eventIds]),
        inArray(domainEvents.status, ["claimed", "dispatching"]),
        eq(domainEvents.lockedBy, params.pageId),
      );
    const failures = new Set<string>();
    for (const [status, eventIds] of [
      ["dispatched", params.dispatched],
      ["failed", params.failed],
    ] as const) {
      if (!eventIds.length) {
        continue;
      }
      const settled = await this.connection
        .update(domainEvents)
        .set({ status, dispatchCompletedAt: new Date(), updatedAt: new Date() })
        .where(owned(eventIds))
        .returning({ eventId: domainEvents.eventId, redelivery: domainEvents.redelivery });
      if (status === "failed") {
        for (const row of settled) {
          failures.add(row.eventId);
        }
      } else {
        const recovered = settled.filter((row) => row.redelivery > 0).map((row) => row.eventId);
        if (recovered.length) {
          await this.connection
            .update(deadLetterQueue)
            .set({ status: "resolved" })
            .where(
              and(
                inScope(deadLetterQueue, params.scope),
                inArray(deadLetterQueue.eventId, recovered),
                eq(deadLetterQueue.status, "retried"),
              ),
            );
        }
      }
    }
    await this.addManyToDLQ(
      params.failures.filter(
        (entry) =>
          failures.has(entry.eventId) &&
          entry.scope.scopeType === params.scope.scopeType &&
          entry.scope.scopeId === params.scope.scopeId,
      ),
    );
    if (params.deliveryWorkflowIds.length) {
      await this.connection
        .delete(eventDeliveryOutcomes)
        .where(
          and(
            inScope(eventDeliveryOutcomes, params.scope),
            inArray(eventDeliveryOutcomes.workflowId, [...params.deliveryWorkflowIds]),
          ),
        );
    }
  }

  /**
   * Whether a page still owns `claimed` rows. A page leaves `claimed` before it returns, so an
   * owner without such rows has finished, whatever its DBOS history still shows.
   */
  async pageHoldsClaimedEvents(scope: EventScope, pageId: string): Promise<boolean> {
    const [row] = await this.connection
      .select({ eventId: domainEvents.eventId })
      .from(domainEvents)
      .where(
        and(
          inScope(domainEvents, scope),
          eq(domainEvents.status, "claimed"),
          eq(domainEvents.lockedBy, pageId),
        ),
      )
      .limit(1);
    return row !== undefined;
  }

  /**
   * Whether a page of this scope would claim events now. With `claimed` rows or a full window it
   * would not, and the outcome of the page in the way enqueues the next coordinator.
   */
  async hasClaimableEvents(scope: EventScope): Promise<boolean> {
    const inStatus = (status: EventDeliveryStatus) =>
      sql`SELECT 1 FROM domain_events WHERE scope_type=${scope.scopeType} AND scope_id=${scope.scopeId} AND status=${status}`;
    const { rows } = await this.connection.execute<{ claimable: boolean }>(sql`
      SELECT EXISTS (${inStatus("pending")})
        AND NOT EXISTS (${inStatus("claimed")})
        AND (SELECT count(*) FROM (${inStatus("dispatching")} LIMIT ${DISPATCH_WINDOW}) inflight)
          < ${DISPATCH_WINDOW} AS claimable
    `);
    return rows[0]?.claimable === true;
  }

  /**
   * Last step of `events.deliver`. A delivery started again under the same ID after its history
   * was removed overwrites the earlier outcome instead of failing.
   */
  async recordDeliveryOutcome(params: {
    workflowId: string;
    scope: EventScope;
    result: EventDeliveryResult;
  }): Promise<void> {
    const values = {
      succeededEventIds: [...params.result.succeededEventIds],
      failedEventIds: [...params.result.failedEventIds],
      attempts: params.result.attempts,
      error: params.result.error ?? null,
      failures: params.result.failures ?? null,
    };
    await this.connection
      .insert(eventDeliveryOutcomes)
      .values({ workflowId: params.workflowId, ...params.scope, ...values })
      .onConflictDoUpdate({
        target: [
          eventDeliveryOutcomes.scopeType,
          eventDeliveryOutcomes.scopeId,
          eventDeliveryOutcomes.workflowId,
        ],
        set: { ...values, createdAt: new Date() },
      });
  }

  async readDeliveryOutcomes(
    scope: EventScope,
    workflowIds: readonly string[],
  ): Promise<Map<string, EventDeliveryResult>> {
    if (!workflowIds.length) {
      return new Map();
    }
    const rows = await this.connection
      .select()
      .from(eventDeliveryOutcomes)
      .where(
        and(
          inScope(eventDeliveryOutcomes, scope),
          inArray(eventDeliveryOutcomes.workflowId, [...workflowIds]),
        ),
      );
    return new Map(
      rows.map((row) => [
        row.workflowId,
        {
          succeededEventIds: row.succeededEventIds,
          failedEventIds: row.failedEventIds,
          attempts: row.attempts,
          ...(row.failures ? { failures: row.failures } : {}),
          ...(row.error ? { error: row.error } : {}),
        },
      ]),
    );
  }

  /**
   * Scopes the scheduler enqueues a coordinator for: any `claimed` row (recovery of a
   * page owner), or `pending` rows while the delivery window still has room.
   *
   * `pending` scopes are walked one index jump at a time, so the cost follows the number
   * of scopes. The window count stops at the window size.
   */
  async listScopesForDispatch(): Promise<EventScope[]> {
    const rows = await this.connection.execute<{
      scope_type: EventScope["scopeType"];
      scope_id: string;
    }>(sql`
      WITH RECURSIVE pending AS (
        (SELECT scope_type,scope_id FROM domain_events WHERE status='pending'
         ORDER BY scope_type,scope_id LIMIT 1)
        UNION ALL
        SELECT next_pair.* FROM pending CROSS JOIN LATERAL (
          SELECT scope_type,scope_id FROM domain_events candidate
          WHERE status='pending' AND (candidate.scope_type,candidate.scope_id)>(pending.scope_type,pending.scope_id)
          ORDER BY scope_type,scope_id LIMIT 1
        ) next_pair
      )
      SELECT scope_type,scope_id FROM domain_events WHERE status='claimed'
      UNION
      SELECT * FROM pending WHERE (
        SELECT count(*) FROM (SELECT 1 FROM domain_events d
        WHERE d.scope_type=pending.scope_type AND d.scope_id=pending.scope_id
        AND status IN ('claimed','dispatching') LIMIT ${DISPATCH_WINDOW}) inflight
      ) < ${DISPATCH_WINDOW}
    `);
    return rows.rows.map((row) => ({ scopeType: row.scope_type, scopeId: row.scope_id }));
  }

  async readDeliveryStatuses(
    scope: EventScope,
    eventIds: readonly string[],
  ): Promise<Map<string, EventDeliveryStatus>> {
    if (!eventIds.length) {
      return new Map();
    }
    const rows = await this.connection
      .select({ eventId: domainEvents.eventId, status: domainEvents.status })
      .from(domainEvents)
      .where(and(inScope(domainEvents, scope), inArray(domainEvents.eventId, [...eventIds])));
    return new Map(rows.map((row) => [row.eventId, row.status]));
  }

  async readDispatchHealth(): Promise<DispatchHealthSnapshot> {
    const rows = await this.connection.execute<{
      unfinished_age: number;
      audit_failed: number;
      audit_pending_age: number;
      stale_claimed: number;
      stale_dispatching: number;
      scopes_with_full_window: number;
      outcome_unknown_dead_letters: number;
    }>(sql`
      SELECT
        (SELECT extract(epoch from NOW()-min(timestamp))::int FROM domain_events WHERE status IN ('pending','claimed','dispatching')) AS unfinished_age,
        (SELECT count(*)::int FROM domain_events WHERE event_type=${AUDIT_FACT} AND status='failed') AS audit_failed,
        (SELECT extract(epoch from NOW()-min(timestamp))::int FROM domain_events WHERE event_type=${AUDIT_FACT} AND status IN ('pending','claimed','dispatching')) AS audit_pending_age,
        (SELECT count(*)::int FROM domain_events
          WHERE status = 'claimed'
            AND dispatch_started_at < NOW() - make_interval(secs => ${CLAIMED_STALE_AFTER_MS / 1000})
        ) AS stale_claimed,
        (SELECT count(*)::int FROM domain_events
          WHERE status = 'dispatching'
            AND dispatch_started_at < NOW() - make_interval(secs => ${DISPATCHING_STALE_AFTER_MS / 1000})
        ) AS stale_dispatching,
        (SELECT count(*)::int FROM (
          SELECT pending.scope_type,pending.scope_id
          FROM (SELECT DISTINCT scope_type,scope_id FROM domain_events WHERE status = 'pending') pending
          WHERE (
            SELECT count(*) FROM domain_events inflight
            WHERE inflight.scope_type=pending.scope_type AND inflight.scope_id=pending.scope_id
              AND inflight.status IN ('claimed', 'dispatching')
          ) >= ${DISPATCH_WINDOW}
        ) full_window) AS scopes_with_full_window,
        (SELECT count(*)::int FROM dead_letter_queue
          WHERE error_code = 'EVENT_DELIVERY_OUTCOME_UNKNOWN'
        ) AS outcome_unknown_dead_letters
    `);
    const row = rows.rows[0];
    return {
      oldestUnfinishedSeconds: Number(row?.unfinished_age ?? 0),
      auditFailed: Number(row?.audit_failed ?? 0),
      auditOldestPendingSeconds: Number(row?.audit_pending_age ?? 0),
      staleClaimed: Number(row?.stale_claimed ?? 0),
      staleDispatching: Number(row?.stale_dispatching ?? 0),
      scopesWithFullWindow: Number(row?.scopes_with_full_window ?? 0),
      outcomeUnknownDeadLetters: Number(row?.outcome_unknown_dead_letters ?? 0),
    };
  }

  async addManyToDLQ(entries: readonly AddToDLQParams[]): Promise<void> {
    if (!entries.length) {
      return;
    }
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    // Keep statements below PostgreSQL's bind-parameter limit during a large failure burst.
    for (let offset = 0; offset < entries.length; offset += 1000) {
      await this.connection
        .insert(deadLetterQueue)
        .values(
          entries.slice(offset, offset + 1000).map((params) => ({
            eventId: params.eventId,
            eventType: params.eventType,
            handlerService: params.handler.service,
            handlerAction: params.handler.action,
            error: params.error,
            errorCode: params.errorCode,
            attempts: params.attempts,
            ...params.scope,
            correlationId: params.correlationId,
            dbosWorkflowId: params.dbosWorkflowId,
            dbosStepName: params.dbosStepName,
            status: "failed",
            expiresAt,
          })),
        )
        .onConflictDoUpdate({
          target: [
            deadLetterQueue.scopeType,
            deadLetterQueue.scopeId,
            deadLetterQueue.eventId,
            deadLetterQueue.handlerService,
            deadLetterQueue.handlerAction,
          ],
          set: {
            error: sql`excluded.error`,
            errorCode: sql`excluded.error_code`,
            attempts: sql`excluded.attempts`,
            failedAt: new Date(),
            dbosWorkflowId: sql`excluded.dbos_workflow_id`,
            dbosStepName: sql`excluded.dbos_step_name`,
            status: "failed",
          },
        });
    }
  }

  async cleanupExpiredDLQ(batchSize: number): Promise<number> {
    const expiredIds = this.connection
      .select({ id: deadLetterQueue.id })
      .from(deadLetterQueue)
      .where(
        and(
          sql`(${deadLetterQueue.eventType} <> ${AUDIT_FACT} OR ${deadLetterQueue.status}='resolved')`,
          isNotNull(deadLetterQueue.expiresAt),
          lt(deadLetterQueue.expiresAt, sql`NOW()`),
        ),
      )
      .limit(batchSize);

    const deleted = await this.connection
      .delete(deadLetterQueue)
      .where(inArray(deadLetterQueue.id, expiredIds))
      .returning({ id: deadLetterQueue.id });

    return deleted.length;
  }

  @Transactional()
  async cleanupOldDomainEvents(cutoffDate: Date, batchSize: number): Promise<number> {
    const oldEventIds = this.connection
      .select({ eventId: domainEvents.eventId })
      .from(domainEvents)
      .where(
        and(
          lt(domainEvents.timestamp, cutoffDate),
          sql`(${domainEvents.eventType} <> ${AUDIT_FACT} OR ${domainEvents.status} = 'dispatched')`,
          inArray(domainEvents.status, ["dispatched", "failed"]),
        ),
      )
      .limit(batchSize);

    const deleted = await this.connection
      .delete(domainEvents)
      .where(inArray(domainEvents.eventId, oldEventIds))
      .returning({ eventId: domainEvents.eventId });

    // Outcomes of deliveries that ended after their page was settled; nobody reads them. Age alone
    // is not enough: while any of the delivery's events is still claimed or dispatching, its page
    // has not settled and still reads this outcome, so the row stays.
    const orphanOutcomes = await this.connection.execute(sql`
      DELETE FROM event_delivery_outcomes o WHERE (o.scope_type,o.scope_id,o.workflow_id) IN (
        SELECT x.scope_type,x.scope_id,x.workflow_id FROM event_delivery_outcomes x
        WHERE x.created_at<${cutoffDate.toISOString()} AND NOT EXISTS (
          SELECT FROM domain_events d WHERE d.scope_type=x.scope_type AND d.scope_id=x.scope_id
          AND d.event_id=ANY(x.succeeded_event_ids || x.failed_event_ids)
          AND d.status IN ('claimed','dispatching')
        ) ORDER BY x.created_at LIMIT ${batchSize} FOR UPDATE SKIP LOCKED
      ) RETURNING workflow_id`);
    return deleted.length + orphanOutcomes.rows.length;
  }

  private sequenceLockKey(event: DomainEvent): string {
    return JSON.stringify([
      "domain_events_sequence:v1",
      eventScope(event.context).scopeType,
      eventScope(event.context).scopeId,
      event.subject.type,
      event.subject.id,
    ]);
  }
}

function toISOString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function inScope(
  table: typeof domainEvents | typeof eventDeliveryOutcomes | typeof deadLetterQueue,
  scope: EventScope,
) {
  return and(eq(table.scopeType, scope.scopeType), eq(table.scopeId, scope.scopeId));
}
