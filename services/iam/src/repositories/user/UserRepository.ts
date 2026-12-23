import { lockOperatorChanges } from "./operatorAccess.js";
import { lockSessionOwner, prepareSessionClosure } from "../auth-session/lockSessions.js";
import {
  Cacheable,
  Invalidates,
  InvalidationScope,
  iamTags,
  type CacheableOptions,
} from "@zaytra/cache";
import { userById } from "../../cache/queries.js";
import { and, eq, inArray, ne } from "drizzle-orm";
import type { TransactionManager } from "@zaytra/service-runtime";
import type { Database } from "../../infrastructure/db/database.js";
import { user, platformUser, authUser, platformRealmId } from "../models/auth.js";

export interface User {
  id: string;
  email: string;
  name: string;
  firstName: string | null;
  lastName: string | null;
  emailVerified: boolean;
  image: string | null;
  locale: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Platform profile and operator commands. Authentication belongs to the realm provider. */
export class UserRepository {
  constructor(
    private readonly db: Database,
    private readonly txManager: TransactionManager<Database>,
  ) {}

  @Cacheable(userById, (id: string) => id)
  async findById(id: string, _options?: CacheableOptions): Promise<User | null> {
    const [row] = await this.txManager.getConnection().select().from(user).where(eq(user.id, id));
    return row ? this.mapDbUser(row) : null;
  }

  async findProfileAvatar(userId: string) {
    const [row] = await this.txManager
      .getConnection()
      .select({ fileId: platformUser.avatarFileId, attachmentId: platformUser.avatarAttachmentId })
      .from(platformUser)
      .where(eq(platformUser.id, userId));
    if (!row) {
      return { found: false, avatar: null };
    }
    const { fileId, attachmentId } = row;
    return { found: true, avatar: fileId && attachmentId ? { fileId, attachmentId } : null };
  }

  async findByIds(ids: string[]): Promise<Map<string, User>> {
    if (ids.length === 0) {
      return new Map();
    }

    const rows = await this.txManager
      .getConnection()
      .select()
      .from(user)
      .where(inArray(user.id, ids));

    return new Map(rows.map((row) => [row.id, this.mapDbUser(row)]));
  }

  async findByEmail(email: string): Promise<User | null> {
    const [row] = await this.txManager
      .getConnection()
      .select()
      .from(user)
      .where(and(eq(user.email, normalizeEmail(email)), eq(user.status, "active")));
    return row ? this.mapDbUser(row) : null;
  }

  @Invalidates(({ args }: { args: [string, ...unknown[]]; result: unknown }) => [
    iamTags.user(args[0]),
  ])
  async updateProfile(
    userId: string,
    updates: {
      firstName?: string;
      lastName?: string;
      avatar?: { fileId: string; attachmentId: string } | null;
      locale?: string;
    },
  ): Promise<User | null> {
    return this.txManager.run(async () => {
      const tx = this.txManager.getConnection();
      const [identity] = await tx
        .update(authUser)
        .set({ updatedAt: new Date() })
        .where(and(eq(authUser.id, userId), eq(authUser.realmId, platformRealmId)))
        .returning({ id: authUser.id });
      if (!identity) {
        return null;
      }
      const { avatar, ...fields } = updates;
      if (Object.values(updates).some((value) => value !== undefined)) {
        await tx
          .update(platformUser)
          .set({
            ...fields,
            avatarFileId: avatar === null ? null : avatar?.fileId,
            avatarAttachmentId: avatar === null ? null : avatar?.attachmentId,
          })
          .where(eq(platformUser.id, userId));
      }
      const [row] = await tx.select().from(user).where(eq(user.id, userId));
      return row ? this.mapDbUser(row) : null;
    });
  }

  @Invalidates(({ args }: { args: [string, ...unknown[]]; result: unknown }) => [
    iamTags.user(args[0]),
  ])
  async delete(userId: string): Promise<boolean> {
    const rows = await this.txManager
      .getConnection()
      .delete(authUser)
      .where(and(eq(authUser.realmId, platformRealmId), eq(authUser.id, userId)))
      .returning({ id: authUser.id });
    return rows.length > 0;
  }

  /** The identity trigger closes sessions and tickets while preserving memberships. */
  async setStatus(userId: string, status: "active" | "blocked") {
    return this.txManager.run(async () => {
      await lockOperatorChanges(this.txManager.getConnection());
      if (status === "blocked") {
        const tx = this.txManager.getConnection();
        const owner = await lockSessionOwner(tx, { userId, realmId: platformRealmId });
        if (!owner || owner.status === status) {
          return false;
        }
        await prepareSessionClosure(tx, owner, undefined, true);
      }
      const [changed] = await this.txManager
        .getConnection()
        .update(authUser)
        .set({ status, updatedAt: new Date() })
        .where(
          and(
            eq(authUser.id, userId),
            eq(authUser.realmId, platformRealmId),
            ne(authUser.status, status),
          ),
        )
        .returning({ id: authUser.id });
      if (changed) {
        InvalidationScope.touch(iamTags.user(userId));
      }
      return Boolean(changed);
    });
  }

  /** Keep an active platform identity stable while creating its first organization. */
  async lockPlatformAccount(userId: string) {
    if (!this.txManager.isInTransaction()) {
      throw new Error("IAM transaction required");
    }
    const [account] = await this.txManager
      .getConnection()
      .select({ id: user.id })
      .from(user)
      .where(and(eq(user.id, userId), eq(user.status, "active")))
      .for("share");
    return account?.id === userId;
  }

  private mapDbUser(row: typeof user.$inferSelect): User {
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      firstName: row.firstName,
      lastName: row.lastName,
      emailVerified: row.emailVerified,
      image: row.avatarFileId,
      locale: row.locale,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
