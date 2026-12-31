import { fromEpochMilliseconds } from "@zaytra/drizzle-query/time";
import { and, desc, eq, inArray, ne, notExists, or, sql } from "drizzle-orm";
import type {
  NotificationChannel,
  NotificationDefinitionKey,
  NotificationPurpose,
  NotificationRecipientSnapshot,
} from "@zaytra/broker-contracts";
import { parseE164Phone } from "@zaytra/phone";
import { BaseRepository } from "../BaseRepository.js";
import {
  notificationDeliveries,
  notificationDeliveryAttempts,
  notificationOccurrences,
  notificationRecipients,
} from "../models/index.js";

export interface MaterializeDefinitionInput {
  organizationId: string;
  definitionKey: NotificationDefinitionKey;
  sourceEventId?: string;
  sourceEventType?: string;
  sourceService: string;
  sourceIdempotencyKey: string;
  subject: { type: string; id: string };
  correlationId: string;
  data: Record<string, unknown>;
  recipients: readonly NotificationRecipientSnapshot[];
  channels: readonly NotificationChannel[];
  targets?: ReadonlyArray<{
    recipient: NotificationRecipientSnapshot;
    channels: readonly NotificationChannel[];
  }>;
  purpose: NotificationPurpose;
  locale?: string;
}

export interface MaterializeDefinitionResult {
  occurrenceId: string;
  deliveryIds: string[];
  deduplicated: boolean;
}

export interface DeliveryBundle {
  delivery: typeof notificationDeliveries.$inferSelect;
  occurrence: typeof notificationOccurrences.$inferSelect;
  recipient: {
    id: string;
    recipientRef: string | null;
    userId: string | null;
    email?: string;
    phone?: string;
    locale: string | null;
    displayName: string | null;
  };
  data: Record<string, unknown>;
}

/** An open provider attempt: anything but FAILED. */
export interface OpenProviderAttempt {
  id: string;
  status: "STARTED" | "ACCEPTED" | "DELIVERED" | "UNKNOWN";
  providerCode?: string;
  providerMessageId?: string;
  errorCode?: string;
}

export type CreateAttemptResult =
  | { kind: "created"; id: string; attemptNumber: number }
  | { kind: "existing"; attempt: OpenProviderAttempt };

export class DeliveryRepository extends BaseRepository {
  async materialize(input: MaterializeDefinitionInput): Promise<MaterializeDefinitionResult> {
    const occurrenceId = await this.generateUuidV7();
    const inserted = await this.connection
      .insert(notificationOccurrences)
      .values({
        id: occurrenceId,
        projectId: this.projectId,
        organizationId: input.organizationId,
        definitionKey: input.definitionKey,
        sourceEventId: input.sourceEventId,
        sourceEventType: input.sourceEventType,
        sourceService: input.sourceService,
        sourceIdempotencyKey: input.sourceIdempotencyKey,
        subjectType: input.subject.type,
        subjectId: input.subject.id,
        correlationId: input.correlationId,
        dataSnapshot: this.protection.encrypt(JSON.stringify(input.data)),
        status: input.recipients.length === 0 ? "SKIPPED" : "PROCESSING",
      })
      .onConflictDoNothing({
        target: [
          notificationOccurrences.projectId,
          notificationOccurrences.sourceIdempotencyKey,
          notificationOccurrences.definitionKey,
        ],
      })
      .returning({ id: notificationOccurrences.id });

    if (!inserted[0]) {
      const existing = (
        await this.connection
          .select({ id: notificationOccurrences.id })
          .from(notificationOccurrences)
          .where(
            and(
              eq(notificationOccurrences.projectId, this.projectId),
              eq(notificationOccurrences.sourceIdempotencyKey, input.sourceIdempotencyKey),
              eq(notificationOccurrences.definitionKey, input.definitionKey),
            ),
          )
          .limit(1)
      )[0];
      if (!existing) {
        throw new Error("Failed to resolve deduplicated occurrence");
      }
      const deliveries = await this.connection
        .select({ id: notificationDeliveries.id })
        .from(notificationDeliveries)
        .where(
          and(
            eq(notificationDeliveries.projectId, this.projectId),
            eq(notificationDeliveries.occurrenceId, existing.id),
          ),
        );
      return {
        occurrenceId: existing.id,
        deliveryIds: deliveries.map((delivery) => delivery.id),
        deduplicated: true,
      };
    }

    const rawTargets =
      input.targets ??
      input.recipients.map((recipient) => ({
        recipient,
        channels: input.channels,
      }));
    const targetsByRecipient = new Map<
      string,
      {
        recipient: NotificationRecipientSnapshot;
        recipientRef: string;
        email?: string;
        phone?: string;
        addressHash?: string;
        channels: Set<NotificationChannel>;
      }
    >();
    for (const [index, target] of rawTargets.entries()) {
      const email = target.recipient.email?.trim().toLowerCase();
      const phone = target.recipient.phone?.trim();
      const address = email || phone;
      const addressHash = address ? this.protection.hash(address) : undefined;
      const recipientRef =
        target.recipient.recipientId ??
        target.recipient.userId ??
        (addressHash ? `address:${addressHash}` : `recipient-${index}`);
      const existing = targetsByRecipient.get(recipientRef);
      if (existing) {
        for (const channel of target.channels) {
          existing.channels.add(channel);
        }
        continue;
      }
      targetsByRecipient.set(recipientRef, {
        recipient: target.recipient,
        recipientRef,
        email,
        phone,
        addressHash,
        channels: new Set(target.channels),
      });
    }
    const deliveryIds: string[] = [];
    for (const target of targetsByRecipient.values()) {
      const recipient = target.recipient;
      const recipientId = await this.generateUuidV7();
      const { email, phone } = target;
      await this.connection.insert(notificationRecipients).values({
        id: recipientId,
        projectId: this.projectId,
        occurrenceId,
        recipientRef: target.recipientRef,
        userId: recipient.userId,
        emailCiphertext: email ? this.protection.encrypt(email) : undefined,
        phoneCiphertext: phone ? this.protection.encrypt(phone) : undefined,
        addressHash: target.addressHash,
        locale: recipient.locale ?? input.locale,
        displayName: recipient.name,
      });

      for (const channel of target.channels) {
        const deliveryId = await this.generateUuidV7();
        const missingAddress = (channel === "EMAIL" && !email) || (channel === "SMS" && !phone);
        const invalidAddress = Boolean(
          (channel === "EMAIL" && email && !isValidEmail(email)) ||
          (channel === "SMS" && phone && !isValidPhone(phone)),
        );
        let status: "PENDING" | "SKIPPED" | "FAILED_PERMANENT" = "PENDING";
        let lastErrorKind: "SKIPPED_MISSING_ADDRESS" | "VALIDATION" | undefined;
        if (missingAddress) {
          status = "SKIPPED";
          lastErrorKind = "SKIPPED_MISSING_ADDRESS";
        } else if (invalidAddress) {
          status = "FAILED_PERMANENT";
          lastErrorKind = "VALIDATION";
        }
        await this.connection.insert(notificationDeliveries).values({
          id: deliveryId,
          projectId: this.projectId,
          occurrenceId,
          recipientId,
          channel,
          purpose: input.purpose,
          status,
          locale: recipient.locale ?? input.locale,
          idempotencyKey: deliveryId,
          lastErrorKind,
          lastErrorCode: invalidAddress ? "INVALID_RECIPIENT_ADDRESS" : undefined,
        });
        if (!missingAddress && !invalidAddress) {
          deliveryIds.push(deliveryId);
        }
      }
    }

    await this.refreshOccurrenceStatus(occurrenceId);
    return { occurrenceId, deliveryIds, deduplicated: false };
  }

  async getBundle(deliveryId: string): Promise<DeliveryBundle | null> {
    const rows = await this.connection
      .select({
        delivery: notificationDeliveries,
        occurrence: notificationOccurrences,
        recipient: notificationRecipients,
      })
      .from(notificationDeliveries)
      .innerJoin(
        notificationOccurrences,
        eq(notificationOccurrences.id, notificationDeliveries.occurrenceId),
      )
      .innerJoin(
        notificationRecipients,
        eq(notificationRecipients.id, notificationDeliveries.recipientId),
      )
      .where(
        and(
          eq(notificationDeliveries.projectId, this.projectId),
          eq(notificationDeliveries.id, deliveryId),
          eq(notificationOccurrences.projectId, this.projectId),
          eq(notificationRecipients.projectId, this.projectId),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (!row) {
      return null;
    }
    return {
      delivery: row.delivery,
      occurrence: row.occurrence,
      recipient: {
        id: row.recipient.id,
        recipientRef: row.recipient.recipientRef,
        userId: row.recipient.userId,
        email: row.recipient.emailCiphertext
          ? this.protection.decrypt(row.recipient.emailCiphertext)
          : undefined,
        phone: row.recipient.phoneCiphertext
          ? this.protection.decrypt(row.recipient.phoneCiphertext)
          : undefined,
        locale: row.recipient.locale,
        displayName: row.recipient.displayName,
      },
      data: JSON.parse(this.protection.decrypt(row.occurrence.dataSnapshot)) as Record<
        string,
        unknown
      >,
    };
  }

  async claim(deliveryId: string): Promise<DeliveryBundle | null> {
    const activeAttempt = this.connection
      .select({ id: notificationDeliveryAttempts.id })
      .from(notificationDeliveryAttempts)
      .where(
        and(
          eq(notificationDeliveryAttempts.deliveryId, notificationDeliveries.id),
          eq(notificationDeliveryAttempts.status, "STARTED"),
        ),
      );
    const rows = await this.connection
      .update(notificationDeliveries)
      .set({ status: "RENDERING", updatedAt: fromEpochMilliseconds(Date.now()) })
      .where(
        and(
          eq(notificationDeliveries.projectId, this.projectId),
          eq(notificationDeliveries.id, deliveryId),
          or(
            inArray(notificationDeliveries.status, ["PENDING", "RETRY_SCHEDULED"]),
            and(
              inArray(notificationDeliveries.status, ["RENDERING", "SENDING"]),
              notExists(activeAttempt),
            ),
          ),
        ),
      )
      .returning({ id: notificationDeliveries.id });
    if (!rows[0]) {
      return null;
    }
    return this.getBundle(deliveryId);
  }

  async recordRendered(input: {
    deliveryId: string;
    contentHash: string;
    renderedContent: Record<string, unknown>;
    templateRevisionId?: string;
    templateSourceVersion?: string;
    locale: string;
  }): Promise<void> {
    await this.connection
      .update(notificationDeliveries)
      .set({
        contentHash: input.contentHash,
        renderedContent: this.protection.encrypt(JSON.stringify(input.renderedContent)),
        templateRevisionId: input.templateRevisionId,
        templateSourceVersion: input.templateSourceVersion,
        locale: input.locale,
        status: "SENDING",
        updatedAt: fromEpochMilliseconds(Date.now()),
      })
      .where(
        and(
          eq(notificationDeliveries.projectId, this.projectId),
          eq(notificationDeliveries.id, input.deliveryId),
        ),
      );
  }

  /**
   * Creates an attempt. For a provider attempt it first looks for an open attempt of the same
   * (delivery, installation) pair: anything not FAILED means the message was or may be sent, and a
   * new send would duplicate it. The delivery row lock serializes concurrent calls; the partial
   * unique index `notification_delivery_attempt_provider_open_key` guards the race in the database.
   */
  async createAttempt(input: {
    deliveryId: string;
    workflowId: string;
    providerCode?: string;
    providerSlotId?: string;
  }): Promise<CreateAttemptResult> {
    if (input.providerSlotId) {
      await this.lockDelivery(input.deliveryId);
      const [open] = await this.connection
        .select({
          id: notificationDeliveryAttempts.id,
          attemptNumber: notificationDeliveryAttempts.attemptNumber,
          workflowId: notificationDeliveryAttempts.workflowId,
          status: notificationDeliveryAttempts.status,
          providerCode: notificationDeliveryAttempts.providerCode,
          providerMessageId: notificationDeliveryAttempts.providerMessageId,
          errorCode: notificationDeliveryAttempts.errorCode,
        })
        .from(notificationDeliveryAttempts)
        .where(
          and(
            eq(notificationDeliveryAttempts.projectId, this.projectId),
            eq(notificationDeliveryAttempts.deliveryId, input.deliveryId),
            eq(notificationDeliveryAttempts.providerSlotId, input.providerSlotId),
            ne(notificationDeliveryAttempts.status, "FAILED"),
          ),
        )
        .limit(1);
      // The `ne` condition is repeated so TypeScript narrows the status.
      if (open && open.status !== "FAILED") {
        // DBOS re-runs the step of the same workflow when the process stopped after the attempt
        // was committed but before the step result was recorded: continue that attempt.
        if (open.status === "STARTED" && open.workflowId === input.workflowId) {
          return { kind: "created", id: open.id, attemptNumber: open.attemptNumber };
        }
        return {
          kind: "existing",
          attempt: {
            id: open.id,
            status: open.status,
            providerCode: open.providerCode ?? undefined,
            providerMessageId: open.providerMessageId ?? undefined,
            errorCode: open.errorCode ?? undefined,
          },
        };
      }
    }

    const deliveryRows = await this.connection
      .update(notificationDeliveries)
      .set({
        attemptCount: sql<number>`${notificationDeliveries.attemptCount} + 1`,
        updatedAt: fromEpochMilliseconds(Date.now()),
      })
      .where(
        and(
          eq(notificationDeliveries.projectId, this.projectId),
          eq(notificationDeliveries.id, input.deliveryId),
        ),
      )
      .returning({ attemptNumber: notificationDeliveries.attemptCount });
    const attemptNumber = deliveryRows[0]?.attemptNumber;
    if (attemptNumber === undefined) {
      throw new Error("DELIVERY_NOT_FOUND");
    }
    const id = await this.generateUuidV7();
    await this.connection.insert(notificationDeliveryAttempts).values({
      id,
      projectId: this.projectId,
      deliveryId: input.deliveryId,
      attemptNumber,
      workflowId: input.workflowId,
      providerCode: input.providerCode,
      providerSlotId: input.providerSlotId,
    });
    return { kind: "created", id, attemptNumber };
  }

  async recordAttemptSuccess(input: {
    attemptId: string;
    state: "ACCEPTED" | "DELIVERED";
    providerMessageId?: string;
    responseCode?: string;
  }): Promise<void> {
    const finishedAt = fromEpochMilliseconds(Date.now());
    await this.connection
      .update(notificationDeliveryAttempts)
      .set({
        status: input.state,
        providerMessageId: input.providerMessageId,
        providerResponseCode: input.responseCode,
        finishedAt,
      })
      .where(
        and(
          eq(notificationDeliveryAttempts.projectId, this.projectId),
          eq(notificationDeliveryAttempts.id, input.attemptId),
        ),
      );
  }

  async finalizeSuccess(input: {
    deliveryId: string;
    state: "ACCEPTED" | "DELIVERED";
    providerCode?: string;
    providerSlotId?: string;
    providerMessageId?: string;
  }): Promise<void> {
    const finishedAt = fromEpochMilliseconds(Date.now());
    const bundle = await this.getBundle(input.deliveryId);
    await this.connection
      .update(notificationDeliveries)
      .set({
        status: input.state,
        providerCode: input.providerCode ?? null,
        providerSlotId: input.providerSlotId ?? null,
        providerMessageId: input.providerMessageId ?? null,
        renderedContent: input.state === "DELIVERED" ? null : bundle?.delivery.renderedContent,
        nextAttemptAt: null,
        lastErrorKind: null,
        lastErrorCode: null,
        updatedAt: finishedAt,
      })
      .where(
        and(
          eq(notificationDeliveries.projectId, this.projectId),
          eq(notificationDeliveries.id, input.deliveryId),
        ),
      );
    if (bundle) {
      await this.refreshOccurrenceStatus(bundle.occurrence.id);
    }
  }

  async recordPreflightFailure(input: {
    deliveryId: string;
    errorKind: string;
    errorCode: string;
  }): Promise<void> {
    const bundle = await this.getBundle(input.deliveryId);
    if (!bundle) {
      return;
    }
    await this.connection
      .update(notificationDeliveries)
      .set({
        status: "FAILED_PERMANENT",
        lastErrorKind: input.errorKind,
        lastErrorCode: input.errorCode,
        updatedAt: fromEpochMilliseconds(Date.now()),
      })
      .where(
        and(
          eq(notificationDeliveries.projectId, this.projectId),
          eq(notificationDeliveries.id, input.deliveryId),
        ),
      );
    await this.refreshOccurrenceStatus(bundle.occurrence.id);
  }

  async recordAttemptFailure(input: {
    attemptId: string;
    errorKind: string;
    errorCode?: string;
    providerMessageId?: string;
    diagnostics?: Record<string, unknown>;
    retry?: {
      nextAttemptAt: string;
    };
  }): Promise<void> {
    const attempt = await this.connection
      .select({
        deliveryId: notificationDeliveryAttempts.deliveryId,
      })
      .from(notificationDeliveryAttempts)
      .where(
        and(
          eq(notificationDeliveryAttempts.projectId, this.projectId),
          eq(notificationDeliveryAttempts.id, input.attemptId),
        ),
      )
      .limit(1);
    const deliveryId = attempt[0]?.deliveryId;
    if (!deliveryId) {
      return;
    }
    await this.lockDelivery(deliveryId);

    const finishedAt = fromEpochMilliseconds(Date.now());
    await this.connection
      .update(notificationDeliveryAttempts)
      .set({
        status: input.errorKind === "UNKNOWN" ? "UNKNOWN" : "FAILED",
        errorKind: input.errorKind,
        errorCode: input.errorCode,
        providerMessageId: input.providerMessageId,
        diagnostics: {
          ...input.diagnostics,
          ...(input.retry
            ? {
                retryScheduled: true,
                nextAttemptAt: input.retry.nextAttemptAt,
              }
            : {}),
        },
        finishedAt,
      })
      .where(
        and(
          eq(notificationDeliveryAttempts.projectId, this.projectId),
          eq(notificationDeliveryAttempts.id, input.attemptId),
        ),
      );
    if (input.retry) {
      await this.refreshDeliveryRetryState(deliveryId);
    }
  }

  async resumeProviderRetry(attemptId: string): Promise<void> {
    const attempts = await this.connection
      .select({
        deliveryId: notificationDeliveryAttempts.deliveryId,
        diagnostics: notificationDeliveryAttempts.diagnostics,
      })
      .from(notificationDeliveryAttempts)
      .where(
        and(
          eq(notificationDeliveryAttempts.projectId, this.projectId),
          eq(notificationDeliveryAttempts.id, attemptId),
        ),
      )
      .limit(1);
    const attempt = attempts[0];
    if (!attempt) {
      return;
    }
    await this.lockDelivery(attempt.deliveryId);
    await this.connection
      .update(notificationDeliveryAttempts)
      .set({
        diagnostics: {
          ...attempt.diagnostics,
          retryScheduled: false,
        },
      })
      .where(
        and(
          eq(notificationDeliveryAttempts.projectId, this.projectId),
          eq(notificationDeliveryAttempts.id, attemptId),
        ),
      );
    await this.refreshDeliveryRetryState(attempt.deliveryId);
  }

  async finalizeFailure(input: {
    deliveryId: string;
    status: "UNKNOWN" | "FAILED_PERMANENT" | "DEAD" | "BLOCKED_NO_PROVIDER";
    errorKind: string;
    errorCode?: string;
    providerCode?: string;
    providerSlotId?: string;
    providerMessageId?: string;
  }): Promise<void> {
    const finishedAt = fromEpochMilliseconds(Date.now());
    const bundle = await this.getBundle(input.deliveryId);
    await this.connection
      .update(notificationDeliveries)
      .set({
        status: input.status,
        providerCode: input.providerCode ?? null,
        providerSlotId: input.providerSlotId ?? null,
        providerMessageId: input.providerMessageId ?? null,
        nextAttemptAt: null,
        lastErrorKind: input.errorKind,
        lastErrorCode: input.errorCode,
        updatedAt: finishedAt,
      })
      .where(
        and(
          eq(notificationDeliveries.projectId, this.projectId),
          eq(notificationDeliveries.id, input.deliveryId),
        ),
      );
    if (bundle) {
      await this.refreshOccurrenceStatus(bundle.occurrence.id);
    }
  }

  async listAttempts(deliveryId: string) {
    return this.connection
      .select()
      .from(notificationDeliveryAttempts)
      .where(
        and(
          eq(notificationDeliveryAttempts.projectId, this.projectId),
          eq(notificationDeliveryAttempts.deliveryId, deliveryId),
        ),
      )
      .orderBy(desc(notificationDeliveryAttempts.attemptNumber));
  }

  private async lockDelivery(deliveryId: string): Promise<void> {
    await this.connection
      .select({ id: notificationDeliveries.id })
      .from(notificationDeliveries)
      .where(
        and(
          eq(notificationDeliveries.projectId, this.projectId),
          eq(notificationDeliveries.id, deliveryId),
        ),
      )
      .for("update");
  }

  private async refreshDeliveryRetryState(deliveryId: string): Promise<void> {
    const attempts = await this.connection
      .select({
        errorKind: notificationDeliveryAttempts.errorKind,
        errorCode: notificationDeliveryAttempts.errorCode,
        diagnostics: notificationDeliveryAttempts.diagnostics,
      })
      .from(notificationDeliveryAttempts)
      .where(
        and(
          eq(notificationDeliveryAttempts.projectId, this.projectId),
          eq(notificationDeliveryAttempts.deliveryId, deliveryId),
        ),
      );
    const scheduled = attempts
      .flatMap((attempt) => {
        const nextAttemptAt = attempt.diagnostics.nextAttemptAt;
        return attempt.diagnostics.retryScheduled === true && typeof nextAttemptAt === "string"
          ? [{ ...attempt, nextAttemptAt }]
          : [];
      })
      .sort((left, right) => left.nextAttemptAt.localeCompare(right.nextAttemptAt));
    const next = scheduled[0];
    await this.connection
      .update(notificationDeliveries)
      .set({
        status: next ? "RETRY_SCHEDULED" : "SENDING",
        nextAttemptAt: next?.nextAttemptAt ?? null,
        ...(next
          ? {
              lastErrorKind: next.errorKind,
              lastErrorCode: next.errorCode,
            }
          : {}),
        updatedAt: fromEpochMilliseconds(Date.now()),
      })
      .where(
        and(
          eq(notificationDeliveries.projectId, this.projectId),
          eq(notificationDeliveries.id, deliveryId),
          inArray(notificationDeliveries.status, ["SENDING", "RETRY_SCHEDULED"]),
        ),
      );
  }

  private async refreshOccurrenceStatus(occurrenceId: string): Promise<void> {
    // Serialize the recalculation before reading the deliveries. After waiting for the lock,
    // a separate SELECT sees the results of the completed transaction.
    await this.connection
      .select({ id: notificationOccurrences.id })
      .from(notificationOccurrences)
      .where(
        and(
          eq(notificationOccurrences.projectId, this.projectId),
          eq(notificationOccurrences.id, occurrenceId),
        ),
      )
      .for("no key update");

    const rows = await this.connection
      .select({
        total: sql<number>`count(*)::int`,
        succeeded: sql<number>`count(*) FILTER (WHERE ${notificationDeliveries.status} IN ('ACCEPTED', 'DELIVERED'))::int`,
        active: sql<number>`count(*) FILTER (WHERE ${notificationDeliveries.status} IN ('PENDING', 'RENDERING', 'SENDING', 'RETRY_SCHEDULED'))::int`,
        failed: sql<number>`count(*) FILTER (WHERE ${notificationDeliveries.status} IN ('UNKNOWN', 'FAILED_PERMANENT', 'DEAD', 'BLOCKED_NO_PROVIDER'))::int`,
      })
      .from(notificationDeliveries)
      .where(
        and(
          eq(notificationDeliveries.projectId, this.projectId),
          eq(notificationDeliveries.occurrenceId, occurrenceId),
        ),
      );
    const counts = rows[0] ?? { total: 0, succeeded: 0, active: 0, failed: 0 };
    let status: "SKIPPED" | "PROCESSING" | "COMPLETED" | "PARTIAL" | "FAILED";
    if (counts.active > 0) {
      status = "PROCESSING";
    } else if (counts.succeeded > 0) {
      status = counts.failed === 0 ? "COMPLETED" : "PARTIAL";
    } else {
      status = counts.failed === 0 ? "SKIPPED" : "FAILED";
    }
    await this.connection
      .update(notificationOccurrences)
      .set({ status, updatedAt: fromEpochMilliseconds(Date.now()) })
      .where(
        and(
          eq(notificationOccurrences.projectId, this.projectId),
          eq(notificationOccurrences.id, occurrenceId),
        ),
      );
  }
}

function isValidEmail(value: string): boolean {
  return value.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/** E.164 that matches the numbering plan of its country. */
function isValidPhone(value: string): boolean {
  return parseE164Phone(value) !== null;
}
