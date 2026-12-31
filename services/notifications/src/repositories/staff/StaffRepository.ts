import { fromEpochMilliseconds } from "@zaytra/drizzle-query/time";
import { and, eq, inArray } from "drizzle-orm";
import type {
  NotificationDefinitionKey,
  NotificationRecipientSnapshot,
} from "@zaytra/broker-contracts";
import { BaseRepository } from "../BaseRepository.js";
import { staffNotificationRecipientEvents, staffNotificationRecipients } from "../models/index.js";

export interface StaffRecipientView {
  id: string;
  userId: string | null;
  name: string;
  email: string;
  locale: string;
  timezone: string;
  enabled: boolean;
  eventKeys: NotificationDefinitionKey[];
  createdAt: string;
  updatedAt: string;
}

export class StaffRepository extends BaseRepository {
  async list(): Promise<StaffRecipientView[]> {
    const recipients = await this.connection
      .select()
      .from(staffNotificationRecipients)
      .where(eq(staffNotificationRecipients.projectId, this.projectId));
    if (recipients.length === 0) {
      return [];
    }
    const events = await this.connection
      .select()
      .from(staffNotificationRecipientEvents)
      .where(
        and(
          eq(staffNotificationRecipientEvents.projectId, this.projectId),
          inArray(
            staffNotificationRecipientEvents.recipientId,
            recipients.map((recipient) => recipient.id),
          ),
          eq(staffNotificationRecipientEvents.enabled, true),
        ),
      );
    return recipients.map((recipient) => ({
      id: recipient.id,
      userId: recipient.userId,
      name: recipient.name,
      email: this.protection.decrypt(recipient.emailCiphertext),
      locale: recipient.locale,
      timezone: recipient.timezone,
      enabled: recipient.enabled,
      eventKeys: events
        .filter((event) => event.recipientId === recipient.id)
        .map((event) => event.definitionKey as NotificationDefinitionKey),
      createdAt: recipient.createdAt,
      updatedAt: recipient.updatedAt,
    }));
  }

  async upsert(input: {
    id?: string;
    userId?: string;
    name: string;
    email: string;
    locale: string;
    timezone: string;
    enabled: boolean;
    eventKeys: readonly NotificationDefinitionKey[];
  }): Promise<StaffRecipientView> {
    const values = {
      projectId: this.projectId,
      userId: input.userId,
      name: input.name,
      emailCiphertext: this.protection.encrypt(input.email),
      emailHash: this.protection.hash(input.email),
      locale: input.locale,
      timezone: input.timezone,
      enabled: input.enabled,
      updatedAt: fromEpochMilliseconds(Date.now()),
    };
    let id = input.id;
    if (id) {
      const rows = await this.connection
        .update(staffNotificationRecipients)
        .set(values)
        .where(
          and(
            eq(staffNotificationRecipients.projectId, this.projectId),
            eq(staffNotificationRecipients.id, id),
          ),
        )
        .returning({ id: staffNotificationRecipients.id });
      if (!rows[0]) {
        throw new Error("STAFF_RECIPIENT_NOT_FOUND");
      }
    } else {
      id = await this.generateUuidV7();
      await this.connection.insert(staffNotificationRecipients).values({
        ...values,
        id,
      });
    }
    await this.connection
      .delete(staffNotificationRecipientEvents)
      .where(
        and(
          eq(staffNotificationRecipientEvents.projectId, this.projectId),
          eq(staffNotificationRecipientEvents.recipientId, id),
        ),
      );
    if (input.eventKeys.length > 0) {
      await this.connection.insert(staffNotificationRecipientEvents).values(
        input.eventKeys.map((definitionKey) => ({
          projectId: this.projectId,
          recipientId: id!,
          definitionKey,
          enabled: true,
        })),
      );
    }
    return (await this.list()).find((recipient) => recipient.id === id)!;
  }

  async delete(id: string): Promise<boolean> {
    const rows = await this.connection
      .delete(staffNotificationRecipients)
      .where(
        and(
          eq(staffNotificationRecipients.projectId, this.projectId),
          eq(staffNotificationRecipients.id, id),
        ),
      )
      .returning({ id: staffNotificationRecipients.id });
    return rows.length === 1;
  }

  async resolveRecipients(
    key: NotificationDefinitionKey,
  ): Promise<NotificationRecipientSnapshot[]> {
    const rows = await this.connection
      .select({ recipient: staffNotificationRecipients })
      .from(staffNotificationRecipients)
      .innerJoin(
        staffNotificationRecipientEvents,
        eq(staffNotificationRecipientEvents.recipientId, staffNotificationRecipients.id),
      )
      .where(
        and(
          eq(staffNotificationRecipients.projectId, this.projectId),
          eq(staffNotificationRecipients.enabled, true),
          eq(staffNotificationRecipientEvents.projectId, this.projectId),
          eq(staffNotificationRecipientEvents.definitionKey, key),
          eq(staffNotificationRecipientEvents.enabled, true),
        ),
      );
    return rows.map(({ recipient }) => ({
      recipientId: recipient.id,
      userId: recipient.userId ?? undefined,
      name: recipient.name,
      email: this.protection.decrypt(recipient.emailCiphertext),
      locale: recipient.locale,
    }));
  }
}
