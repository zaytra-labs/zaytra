import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { and, eq, getViewSelectedFields, gt, isNull, sql } from "drizzle-orm";
import {
  applicationRealmId,
  platformRealmId,
  session,
  user,
  type Session,
  type User,
} from "../models/auth.js";
import { readyOrganization } from "../organization/organizationReadiness.js";
import { ReadOnly, type TransactionManager } from "@zaytra/service-runtime";
import { assertApplicationId, type RealmLocator } from "../../auth/AuthScope.js";
import type { Database } from "../../infrastructure/db/database.js";
import { BaseRepository } from "../BaseRepository.js";
import {
  applicationAuthConfiguration,
  applicationUser,
  type ApplicationUser,
} from "../models/application-auth.js";
import { application, organization } from "../models/authorization.js";

export type ValidatedAuthSession =
  | { kind: "platform"; session: Session; user: User }
  | {
      kind: "application";
      session: Session;
      user: ApplicationUser;
    };

/**
 * Creates repositories bound to exactly one authentication realm.
 * Application access always requires an explicit application ID.
 */
export class AuthSessionRepositoryFactory {
  constructor(
    private readonly db: Database,
    private readonly txManager: TransactionManager<Database>,
  ) {}

  forRealm(realm: RealmLocator): AuthSessionRepository {
    return new AuthSessionRepository(this.db, this.txManager, realm);
  }
}

export class AuthSessionRepository extends BaseRepository {
  constructor(
    db: Database,
    txManager: TransactionManager<Database>,
    private readonly scope: RealmLocator,
  ) {
    super(db, txManager);
    if (scope.kind === "application") {
      assertApplicationId(scope.applicationId);
    }
  }

  /**
   * Validate the live database state behind an access JWT.
   * A valid signature alone is insufficient because sessions can be revoked
   * before the access token expires.
   */
  @ReadOnly()
  async validate(userId: string, sessionId: string): Promise<ValidatedAuthSession | null> {
    if (this.scope.kind === "application") {
      const [result] = await this.connection
        .select({ session, user: getViewSelectedFields(applicationUser) })
        .from(session)
        .innerJoin(
          applicationUser,
          and(eq(applicationUser.realmId, session.realmId), eq(applicationUser.id, session.userId)),
        )
        .innerJoin(application, eq(application.id, applicationUser.applicationId))
        .innerJoin(organization, eq(organization.id, application.organizationId))
        .innerJoin(
          applicationAuthConfiguration,
          eq(applicationAuthConfiguration.applicationId, application.id),
        )
        .where(
          and(
            eq(session.realmId, applicationRealmId(this.scope.applicationId)),
            eq(session.id, sessionId),
            eq(session.userId, userId),
            gt(session.expiresAt, fromEpochMilliseconds(Date.now())),
            gt(session.expiresAt, sql`statement_timestamp()`),
            eq(applicationUser.status, "active"),
            eq(applicationAuthConfiguration.realmEnabled, true),
            isNull(application.deletedAt),
            readyOrganization,
          ),
        )
        .limit(1);

      return result ? { kind: "application", session: result.session, user: result.user } : null;
    }

    const [result] = await this.connection
      .select({ session, user: getViewSelectedFields(user) })
      .from(session)
      .innerJoin(user, and(eq(user.id, session.userId), eq(user.realmId, session.realmId)))
      .where(
        and(
          eq(session.realmId, platformRealmId),
          eq(user.status, "active"),
          eq(session.id, sessionId),
          eq(session.userId, userId),
          gt(session.expiresAt, fromEpochMilliseconds(Date.now())),
          gt(session.expiresAt, sql`statement_timestamp()`),
        ),
      )
      .limit(1);

    return result ? { kind: "platform", session: result.session, user: result.user } : null;
  }
}
