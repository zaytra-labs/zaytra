import { and, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { Transactional, TransactionManager, type DrizzleDataSource } from "@zaytra/service-runtime";
import type { DomainEvent, EventDeliveryStatus } from "@zaytra/event-contracts";
import type { Database } from "../infrastructure/db/database.js";
import {
  DOMAIN_EVENTS_DISPATCH_POSITION_SEQ,
  domainEvents,
  type DomainEventRecord,
} from "./models/domainEvents.js";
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
  db: Database;
  dbosDataSource: DrizzleDataSource<Database>;
}

export interface AddToDLQParams {
  eventId: string;
  eventType: string;
  organizationId: string;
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
  pageId: string;
  /** Delivery workflows of the page; their recorded outcomes are consumed by the settlement. */
  deliveryWorkflowIds: readonly string[];
  dispatched: readonly string[];
  failed: readonly string[];
  failures: readonly AddToDLQParams[];
}

export interface DispatchHealthSnapshot {
  staleClaimed: number;
  staleDispatching: number;
  organizationsWithFullWindow: number;
  outcomeUnknownDeadLetters: number;
}

export class Repository {
  /** Read-only immutable snapshot hydration, intentionally not a DBOS checkpoint. */
  async readDeliverySnapshots(refs: readonly EventReference[]): Promise<DomainEvent[]> {
    const first = refs[0];
    if (!first) {
      throw new Error("Event snapshot references are required");
    }
    if (refs.some((ref) => ref.context.organizationId !== first.context.organizationId)) {
      throw new Error("Event snapshots must belong to one organization");
    }
    const records = await this.connection
      .select()
      .from(domainEvents)
      .where(
        and(
          eq(domainEvents.organizationId, first.context.organizationId),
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
  ) {
    this.txManager = txManager;
  }

  static async create(config: RepositoryConfig): Promise<Repository> {
    const txManager = new TransactionManager(config.db);
    return new Repository(config.db, txManager, config.dbosDataSource);
  }

  get connection(): Database {
    return this.txManager.getConnection() as Database;
  }

  async close(): Promise<void> {
    // Connection pool managed by DatabaseModule.
  }

  @Transactional()
  async persistPendingEvent(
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

    const existing = await this.connection
      .select({
        eventId: domainEvents.eventId,
        timestamp: domainEvents.timestamp,
        eventSequence: domainEvents.eventSequence,
      })
      .from(domainEvents)
      .where(eq(domainEvents.eventId, event.eventId))
      .limit(1);

    if (existing[0]) {
      return {
        eventId: existing[0].eventId,
        timestamp: toISOString(existing[0].timestamp),
        eventSequence: existing[0].eventSequence,
      };
    }

    const nextSequenceRows = await this.connection
      .select({
        eventSequence: sql<number>`COALESCE(MAX(${domainEvents.eventSequence}), 0) + 1`,
      })
      .from(domainEvents)
      .where(
        and(
          eq(domainEvents.organizationId, event.context.organizationId),
          eq(domainEvents.subjectType, event.subject.type),
          eq(domainEvents.subjectId, event.subject.id),
        ),
      );

    const eventSequence = Number(nextSequenceRows[0]?.eventSequence ?? 1);

    await this.connection.insert(domainEvents).values({
      eventId: event.eventId,
      eventType: event.eventType,
      eventSequence,
      source: event.source,
      timestamp: realTimestamp,
      organizationId: event.context.organizationId,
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
   * Accepts the next page of an organization. Runs inside the transactional step of
   * `events.dispatchPage`, so the status change and the DBOS checkpoint commit together.
   */
  async acceptDispatchPage(
    organizationId: string,
    pageId: string,
  ): Promise<DispatchPageAcceptance> {
    // Serializes accepts of one organization: two pages must never own claimed rows at once.
    await this.connection.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`domain_events_dispatch:v1:${organizationId}`}, 0))`,
    );
    const [owner] = await this.connection
      .select({ lockedBy: domainEvents.lockedBy })
      .from(domainEvents)
      .where(
        and(
          eq(domainEvents.organizationId, organizationId),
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
        and(
          eq(domainEvents.organizationId, organizationId),
          inArray(domainEvents.status, ["claimed", "dispatching"]),
        ),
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
        .where(
          and(eq(domainEvents.organizationId, organizationId), eq(domainEvents.status, "pending")),
        )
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
    pageId: string;
    delivered: readonly string[];
    unsubscribed: readonly string[];
  }): Promise<void> {
    const owned = (eventIds: readonly string[]) =>
      and(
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
        inArray(domainEvents.eventId, [...eventIds]),
        inArray(domainEvents.status, ["claimed", "dispatching"]),
        eq(domainEvents.lockedBy, params.pageId),
      );
    for (const [status, eventIds] of [
      ["dispatched", params.dispatched],
      ["failed", params.failed],
    ] as const) {
      if (!eventIds.length) {
        continue;
      }
      await this.connection
        .update(domainEvents)
        .set({ status, dispatchCompletedAt: new Date(), updatedAt: new Date() })
        .where(owned(eventIds));
    }
    await this.addManyToDLQ(params.failures);
    if (params.deliveryWorkflowIds.length) {
      await this.connection
        .delete(eventDeliveryOutcomes)
        .where(inArray(eventDeliveryOutcomes.workflowId, [...params.deliveryWorkflowIds]));
    }
  }

  /**
   * Whether a page still owns `claimed` rows. A page leaves `claimed` before it returns, so an
   * owner without such rows has finished, whatever its DBOS history still shows.
   */
  async pageHoldsClaimedEvents(organizationId: string, pageId: string): Promise<boolean> {
    const [row] = await this.connection
      .select({ eventId: domainEvents.eventId })
      .from(domainEvents)
      .where(
        and(
          eq(domainEvents.organizationId, organizationId),
          eq(domainEvents.status, "claimed"),
          eq(domainEvents.lockedBy, pageId),
        ),
      )
      .limit(1);
    return row !== undefined;
  }

  /**
   * Last step of `events.deliver`. A delivery started again under the same ID after its history
   * was removed overwrites the earlier outcome instead of failing.
   */
  async recordDeliveryOutcome(params: {
    workflowId: string;
    organizationId: string;
    result: EventDeliveryResult;
  }): Promise<void> {
    const values = {
      succeededEventIds: [...params.result.succeededEventIds],
      failedEventIds: [...params.result.failedEventIds],
      attempts: params.result.attempts,
      error: params.result.error ?? null,
    };
    await this.connection
      .insert(eventDeliveryOutcomes)
      .values({ workflowId: params.workflowId, organizationId: params.organizationId, ...values })
      .onConflictDoUpdate({
        target: eventDeliveryOutcomes.workflowId,
        set: { ...values, createdAt: new Date() },
      });
  }

  async readDeliveryOutcomes(
    workflowIds: readonly string[],
  ): Promise<Map<string, EventDeliveryResult>> {
    if (!workflowIds.length) {
      return new Map();
    }
    const rows = await this.connection
      .select()
      .from(eventDeliveryOutcomes)
      .where(inArray(eventDeliveryOutcomes.workflowId, [...workflowIds]));
    return new Map(
      rows.map((row) => [
        row.workflowId,
        {
          succeededEventIds: row.succeededEventIds,
          failedEventIds: row.failedEventIds,
          attempts: row.attempts,
          ...(row.error ? { error: row.error } : {}),
        },
      ]),
    );
  }

  /**
   * Organizations the scheduler enqueues a coordinator for: any `claimed` row (recovery of a
   * page owner), or `pending` rows while the delivery window still has room.
   *
   * `pending` organizations are walked one index jump at a time, so the cost follows the number
   * of organizations, not the pending backlog; the window count stops at the window size.
   */
  async listOrganizationsForDispatch(): Promise<string[]> {
    const rows = await this.connection.execute<{ organization_id: string }>(sql`
      WITH RECURSIVE pending (organization_id) AS (
        (
          SELECT organization_id FROM domain_events
          WHERE status = 'pending'
          ORDER BY organization_id
          LIMIT 1
        )
        UNION ALL
        SELECT (
          SELECT candidate.organization_id FROM domain_events candidate
          WHERE candidate.status = 'pending'
            AND candidate.organization_id > pending.organization_id
          ORDER BY candidate.organization_id
          LIMIT 1
        )
        FROM pending
        WHERE pending.organization_id IS NOT NULL
      )
      SELECT DISTINCT organization_id FROM domain_events WHERE status = 'claimed'
      UNION
      SELECT pending.organization_id
      FROM pending
      WHERE pending.organization_id IS NOT NULL
        AND (
          SELECT count(*) FROM (
            SELECT 1 FROM domain_events inflight
            WHERE inflight.organization_id = pending.organization_id
              AND inflight.status IN ('claimed', 'dispatching')
            LIMIT ${DISPATCH_WINDOW}
          ) window_rows
        ) < ${DISPATCH_WINDOW}
    `);
    return rows.rows.map((row) => row.organization_id);
  }

  async readDeliveryStatuses(
    organizationId: string,
    eventIds: readonly string[],
  ): Promise<Map<string, EventDeliveryStatus>> {
    if (!eventIds.length) {
      return new Map();
    }
    const rows = await this.connection
      .select({ eventId: domainEvents.eventId, status: domainEvents.status })
      .from(domainEvents)
      .where(
        and(
          eq(domainEvents.organizationId, organizationId),
          inArray(domainEvents.eventId, [...eventIds]),
        ),
      );
    return new Map(rows.map((row) => [row.eventId, row.status]));
  }

  async readDispatchHealth(): Promise<DispatchHealthSnapshot> {
    const rows = await this.connection.execute<{
      stale_claimed: number;
      stale_dispatching: number;
      organizations_with_full_window: number;
      outcome_unknown_dead_letters: number;
    }>(sql`
      SELECT
        (SELECT count(*)::int FROM domain_events
          WHERE status = 'claimed'
            AND dispatch_started_at < NOW() - make_interval(secs => ${CLAIMED_STALE_AFTER_MS / 1000})
        ) AS stale_claimed,
        (SELECT count(*)::int FROM domain_events
          WHERE status = 'dispatching'
            AND dispatch_started_at < NOW() - make_interval(secs => ${DISPATCHING_STALE_AFTER_MS / 1000})
        ) AS stale_dispatching,
        (SELECT count(*)::int FROM (
          SELECT pending.organization_id
          FROM (SELECT DISTINCT organization_id FROM domain_events WHERE status = 'pending') pending
          WHERE (
            SELECT count(*) FROM domain_events inflight
            WHERE inflight.organization_id = pending.organization_id
              AND inflight.status IN ('claimed', 'dispatching')
          ) >= ${DISPATCH_WINDOW}
        ) full_window) AS organizations_with_full_window,
        (SELECT count(*)::int FROM dead_letter_queue
          WHERE error_code = 'EVENT_DELIVERY_OUTCOME_UNKNOWN'
        ) AS outcome_unknown_dead_letters
    `);
    const row = rows.rows[0];
    return {
      staleClaimed: Number(row?.stale_claimed ?? 0),
      staleDispatching: Number(row?.stale_dispatching ?? 0),
      organizationsWithFullWindow: Number(row?.organizations_with_full_window ?? 0),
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
            organizationId: params.organizationId,
            correlationId: params.correlationId,
            dbosWorkflowId: params.dbosWorkflowId,
            dbosStepName: params.dbosStepName,
            status: "failed",
            expiresAt,
          })),
        )
        .onConflictDoUpdate({
          target: [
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
      .where(and(isNotNull(deadLetterQueue.expiresAt), lt(deadLetterQueue.expiresAt, sql`NOW()`)))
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
    const orphanOutcomes = await this.connection
      .delete(eventDeliveryOutcomes)
      .where(
        inArray(
          eventDeliveryOutcomes.workflowId,
          this.connection
            .select({ workflowId: eventDeliveryOutcomes.workflowId })
            .from(eventDeliveryOutcomes)
            .where(
              and(
                lt(eventDeliveryOutcomes.createdAt, cutoffDate),
                sql`NOT EXISTS (
                  SELECT 1 FROM ${domainEvents}
                  WHERE ${domainEvents.eventId} = ANY(
                    ${eventDeliveryOutcomes.succeededEventIds} || ${eventDeliveryOutcomes.failedEventIds}
                  )
                    AND ${domainEvents.status} IN ('claimed', 'dispatching')
                )`,
              ),
            )
            .limit(batchSize),
        ),
      )
      .returning({ workflowId: eventDeliveryOutcomes.workflowId });

    return deleted.length + orphanOutcomes.length;
  }

  private sequenceLockKey(event: DomainEvent): string {
    return [
      "domain_events_sequence:v1",
      event.context.organizationId,
      event.subject.type,
      event.subject.id,
    ].join(":");
  }
}

function toISOString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
