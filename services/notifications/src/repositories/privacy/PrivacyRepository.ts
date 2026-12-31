import { fromEpochMilliseconds } from "@zaytra/drizzle-query/time";
import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { BaseRepository } from "../BaseRepository.js";
import {
  notificationDeliveries,
  notificationOccurrences,
  notificationRecipients,
} from "../models/index.js";

const RETENTION_BATCH_SIZE = 500;

export interface RetentionCutoffs {
  definitionKeys: readonly string[];
  snapshotCutoff: string;
  renderedCutoff: string;
}

export interface RetentionCleanupResult {
  occurrencesPurged: number;
  renderedDeliveriesPurged: number;
}

export class PrivacyRepository extends BaseRepository {
  /**
   * Purges expired snapshots and rendered content. Definitions listed in `policies` use their own
   * cutoffs; every other definition key, including removed definitions, uses the default ones.
   */
  async runRetentionCleanup(input: {
    policies: readonly RetentionCutoffs[];
    defaults: Omit<RetentionCutoffs, "definitionKeys">;
  }): Promise<RetentionCleanupResult> {
    const byCutoff = (
      column: typeof notificationOccurrences.createdAt | typeof notificationDeliveries.createdAt,
      cutoff: (policy: Omit<RetentionCutoffs, "definitionKeys">) => string,
    ): SQL => {
      const policies = input.policies.filter((policy) => policy.definitionKeys.length > 0);
      const keys = policies.flatMap((policy) => policy.definitionKeys);
      return or(
        ...policies.map((policy) =>
          and(
            inArray(notificationOccurrences.definitionKey, [...policy.definitionKeys]),
            lte(column, cutoff(policy)),
          ),
        ),
        keys.length > 0
          ? and(
              notInArray(notificationOccurrences.definitionKey, keys),
              lte(column, cutoff(input.defaults)),
            )
          : lte(column, cutoff(input.defaults)),
      )!;
    };
    const occurrences = await this.connection
      .select({ id: notificationOccurrences.id })
      .from(notificationOccurrences)
      .where(
        and(
          isNull(notificationOccurrences.piiPurgedAt),
          byCutoff(notificationOccurrences.createdAt, (policy) => policy.snapshotCutoff),
        ),
      )
      .limit(RETENTION_BATCH_SIZE);
    const occurrenceIds = occurrences.map(({ id }) => id);
    let renderedWithExpiredOccurrence = 0;
    if (occurrenceIds.length > 0) {
      await this.connection
        .update(notificationRecipients)
        .set({
          recipientRef: sql<string>`'purged:' || ${notificationRecipients.id}::text`,
          userId: null,
          emailCiphertext: null,
          phoneCiphertext: null,
          addressHash: null,
          displayName: null,
          suppressionResult: "PII_PURGED_RETENTION",
        })
        .where(inArray(notificationRecipients.occurrenceId, occurrenceIds));
      const clearedDeliveries = await this.connection
        .update(notificationDeliveries)
        .set({ renderedContent: null, updatedAt: fromEpochMilliseconds(Date.now()) })
        .where(
          and(
            inArray(notificationDeliveries.occurrenceId, occurrenceIds),
            isNotNull(notificationDeliveries.renderedContent),
          ),
        )
        .returning({ id: notificationDeliveries.id });
      renderedWithExpiredOccurrence = clearedDeliveries.length;
      await this.connection
        .update(notificationOccurrences)
        .set({
          dataSnapshot: this.redactedSnapshot("retention_expired"),
          piiPurgedAt: fromEpochMilliseconds(Date.now()),
          updatedAt: fromEpochMilliseconds(Date.now()),
        })
        .where(inArray(notificationOccurrences.id, occurrenceIds));
    }

    const rendered = await this.connection
      .select({ id: notificationDeliveries.id })
      .from(notificationDeliveries)
      .innerJoin(
        notificationOccurrences,
        eq(notificationOccurrences.id, notificationDeliveries.occurrenceId),
      )
      .where(
        and(
          isNull(notificationOccurrences.piiPurgedAt),
          isNotNull(notificationDeliveries.renderedContent),
          byCutoff(notificationDeliveries.createdAt, (policy) => policy.renderedCutoff),
        ),
      )
      .limit(RETENTION_BATCH_SIZE);
    const renderedIds = rendered.map(({ id }) => id);
    if (renderedIds.length > 0) {
      await this.connection
        .update(notificationDeliveries)
        .set({ renderedContent: null, updatedAt: fromEpochMilliseconds(Date.now()) })
        .where(inArray(notificationDeliveries.id, renderedIds));
    }

    return {
      occurrencesPurged: occurrenceIds.length,
      renderedDeliveriesPurged: renderedWithExpiredOccurrence + renderedIds.length,
    };
  }

  private redactedSnapshot(reason: string): string {
    return this.protection.encrypt(JSON.stringify({ redacted: true, reason }));
  }
}
