import { fromEpochMilliseconds } from "@zaytra/drizzle-query/time";
import { and, eq, inArray, or } from "drizzle-orm";
import type { NotificationChannel, NotificationDefinitionKey } from "@zaytra/broker-contracts";
import { BaseRepository } from "../BaseRepository.js";
import { notificationChannelSettings, notificationDefinitionSettings } from "../models/index.js";

export class SettingsRepository extends BaseRepository {
  async getDefinitionSetting(key: NotificationDefinitionKey) {
    const rows = await this.connection
      .select()
      .from(notificationDefinitionSettings)
      .where(
        and(
          eq(notificationDefinitionSettings.projectId, this.projectId),
          eq(notificationDefinitionSettings.definitionKey, key),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  }

  async listDefinitionSettings() {
    return this.connection
      .select()
      .from(notificationDefinitionSettings)
      .where(eq(notificationDefinitionSettings.projectId, this.projectId));
  }

  async getDefinitionSettings(keys: readonly NotificationDefinitionKey[]) {
    return this.connection
      .select()
      .from(notificationDefinitionSettings)
      .where(
        and(
          eq(notificationDefinitionSettings.projectId, this.projectId),
          inArray(notificationDefinitionSettings.definitionKey, [...keys]),
        ),
      );
  }

  async setDefinitionEnabled(input: {
    key: NotificationDefinitionKey;
    enabled: boolean;

    updatedBy?: string;
  }) {
    const current = await this.getDefinitionSetting(input.key);
    if (!current) {
      const rows = await this.connection
        .insert(notificationDefinitionSettings)
        .values({
          projectId: this.projectId,
          definitionKey: input.key,
          enabled: input.enabled,
          updatedBy: input.updatedBy,
        })
        .returning();
      return rows[0]!;
    }
    const rows = await this.connection
      .update(notificationDefinitionSettings)
      .set({
        enabled: input.enabled,
        updatedBy: input.updatedBy,
        updatedAt: fromEpochMilliseconds(Date.now()),
      })
      .where(
        and(
          eq(notificationDefinitionSettings.projectId, this.projectId),
          eq(notificationDefinitionSettings.definitionKey, input.key),
        ),
      )
      .returning();
    return rows[0]!;
  }

  async getChannelSetting(key: NotificationDefinitionKey, channel: NotificationChannel) {
    const rows = await this.connection
      .select()
      .from(notificationChannelSettings)
      .where(
        and(
          eq(notificationChannelSettings.projectId, this.projectId),
          eq(notificationChannelSettings.definitionKey, key),
          eq(notificationChannelSettings.channel, channel),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  }

  async listChannelSettings(key?: NotificationDefinitionKey) {
    const where = key
      ? and(
          eq(notificationChannelSettings.projectId, this.projectId),
          eq(notificationChannelSettings.definitionKey, key),
        )
      : eq(notificationChannelSettings.projectId, this.projectId);
    return this.connection.select().from(notificationChannelSettings).where(where);
  }

  async getChannelSettings(
    keys: readonly {
      key: NotificationDefinitionKey;
      channel: NotificationChannel;
    }[],
  ) {
    return this.connection
      .select()
      .from(notificationChannelSettings)
      .where(
        and(
          eq(notificationChannelSettings.projectId, this.projectId),
          or(
            ...keys.map(({ key, channel }) =>
              and(
                eq(notificationChannelSettings.definitionKey, key),
                eq(notificationChannelSettings.channel, channel),
              ),
            ),
          ),
        ),
      );
  }

  async setChannelEnabled(input: {
    key: NotificationDefinitionKey;
    channel: NotificationChannel;
    enabled: boolean;

    senderName?: string;
    senderEmail?: string;
    replyTo?: string;
  }) {
    const current = await this.getChannelSetting(input.key, input.channel);
    if (!current) {
      const rows = await this.connection
        .insert(notificationChannelSettings)
        .values({
          projectId: this.projectId,
          definitionKey: input.key,
          channel: input.channel,
          enabled: input.enabled,
          senderName: input.senderName,
          senderEmail: input.senderEmail,
          replyTo: input.replyTo,
        })
        .returning();
      return rows[0]!;
    }
    const rows = await this.connection
      .update(notificationChannelSettings)
      .set({
        enabled: input.enabled,
        senderName: input.senderName ?? current.senderName,
        senderEmail: input.senderEmail ?? current.senderEmail,
        replyTo: input.replyTo ?? current.replyTo,
        updatedAt: fromEpochMilliseconds(Date.now()),
      })
      .where(
        and(
          eq(notificationChannelSettings.projectId, this.projectId),
          eq(notificationChannelSettings.definitionKey, input.key),
          eq(notificationChannelSettings.channel, input.channel),
        ),
      )
      .returning();
    return rows[0]!;
  }
}
