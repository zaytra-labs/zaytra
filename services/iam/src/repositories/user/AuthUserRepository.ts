import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { InvalidationScope, iamTags } from "@zaytra/cache";
import { applicationCapacity } from "../organization/capacity.js";
import { APIError, BetterAuthError } from "@better-auth/core/error";
import { lockOperatorChanges } from "./operatorAccess.js";
import { lockIdentityProfiles } from "./lockIdentityProfiles.js";
import { recordAuthEffect } from "../../services/ApplicationAuthAuditService.js";
import { BaseRepository } from "../BaseRepository.js";
import type { RealmLocator, AuthRealm } from "../../auth/AuthScope.js";
import { iamTransactions, type Database } from "../../infrastructure/db/database.js";
import {
  applicationProfile,
  applicationUser,
  authUser,
  platformUser,
  user,
  platformRealmId,
  applicationRealmId,
  type ApplicationUser,
} from "../models/auth.js";
import type { ApplicationUserProjectionField } from "@zaytra/event-contracts";
import { APPLICATION_USER_PROJECTION_FIELDS } from "../../services/ApplicationUserLifecyclePort.js";

interface Write {
  id: string;
  email: string;
  emailVerified?: boolean;
  twoFactorEnabled?: boolean;
  phoneNumber?: string | null;
  phoneNumberVerified?: boolean;
  syntheticEmail?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
  firstName?: string | null;
  lastName?: string | null;
  name?: string;
  image?: string | null;
}

type Projection = Pick<ApplicationUser, ApplicationUserProjectionField>;

/** A user whose public projection has a different value after the write. */
export interface ProjectionChange {
  readonly userId: string;
  readonly changedFields: readonly ApplicationUserProjectionField[];
  readonly updatedAt: Date;
}

export const changedProjectionFields = (before: Projection, after: Projection) =>
  APPLICATION_USER_PROJECTION_FIELDS.filter((field) => before[field] !== after[field]);

/** All profile predicates are evaluated by PostgreSQL on the joined read model. */
export class AuthUserRepository extends BaseRepository {
  constructor(
    db: Database,
    private readonly scope: RealmLocator | AuthRealm,
  ) {
    super(db, iamTransactions(db));
  }
  private get view() {
    return this.scope.kind === "platform" ? user : applicationUser;
  }
  private get realm() {
    if ("id" in this.scope) {
      return this.scope.id;
    }
    return this.scope.kind === "platform"
      ? platformRealmId
      : applicationRealmId(this.scope.applicationId);
  }

  async create(data: Partial<Write>) {
    return this.txManager.run(async () => {
      if (!data.id || !data.email) {
        throw new BetterAuthError("An identity requires an ID and email");
      }
      if (this.scope.kind === "application") {
        const error = await applicationCapacity(
          this.connection,
          this.scope.applicationId,
          "id" in this.scope ? this.scope.id : undefined,
        );
        if (error) {
          throw new APIError(error === "POLICY_UNAVAILABLE" ? "SERVICE_UNAVAILABLE" : "FORBIDDEN", {
            code: error,
            message:
              error === "POLICY_UNAVAILABLE"
                ? "Identity policy unavailable"
                : "Application user limit reached",
          });
        }
      }
      const [created] = await this.connection
        .insert(authUser)
        .values({
          realmId: this.realm,
          id: data.id,
          email: data.email.trim().toLowerCase(),
          emailVerified: data.emailVerified,
          phoneNumber: data.phoneNumber,
          phoneNumberVerified: data.phoneNumberVerified,
          syntheticEmail: data.syntheticEmail,
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        })
        .returning({ id: authUser.id, realmId: authUser.realmId });
      if (!created) {
        throw new BetterAuthError("Cannot create authentication identity");
      }
      const profile = { ...created, ...profileFields(data) };
      if (this.scope.kind === "platform") {
        await this.connection.insert(platformUser).values(profile);
      } else {
        await this.connection.insert(applicationProfile).values(profile);
      }
      const [row] = await this.read([created.id]);
      if (!row) {
        throw new BetterAuthError("Identity profile is missing");
      }
      return row;
    });
  }

  private read(ids: string[]) {
    const view = this.view;
    return this.connection
      .select()
      .from(view)
      .where(and(eq(view.realmId, this.realm), inArray(view.id, ids)));
  }

  /** `observe` receives the changes of the projection before the transaction commits. */
  async change(
    where: SQL | undefined,
    patch: Partial<Write> | null,
    many: boolean,
    observe?: (change: ProjectionChange) => void,
  ) {
    return this.txManager.run(async () => {
      const view = this.view;
      const profile = this.scope.kind === "platform" ? platformUser : applicationProfile;
      const predicate = and(eq(view.realmId, this.realm), where);
      const selection = this.connection
        .select({ id: view.id })
        .from(view)
        .where(predicate)
        .orderBy(view.id)
        .$dynamic();
      if (!many) {
        selection.limit(1);
      }
      if (
        this.scope.kind === "platform" &&
        (!patch || patch.emailVerified !== undefined || patch.syntheticEmail !== undefined)
      ) {
        await lockOperatorChanges(this.connection);
      }
      const locked = await lockIdentityProfiles(this.connection, this.realm, profile, selection);
      if (!locked.length) {
        return [];
      }
      // A concurrent writer may have changed a matching field while we waited.
      const matches = await this.connection
        .select()
        .from(view)
        .where(and(predicate, inArray(view.id, locked)))
        .orderBy(view.id);
      const ids = matches.map(({ id }) => id);
      if (!ids.length) {
        return [];
      }
      if (this.scope.kind === "platform") {
        InvalidationScope.touch(...ids.map((id) => iamTags.user(id)));
      }
      const owned = and(eq(authUser.realmId, this.realm), inArray(authUser.id, ids));
      if (!patch) {
        await this.connection.delete(authUser).where(owned);
        for (const row of matches) {
          await recordAuthEffect(this.connection, row.realmId, "account_changed", row.id);
        }
        return matches;
      }
      if (patch.id !== undefined) {
        throw new BetterAuthError("Identity ID is immutable");
      }
      const email = patch.email?.trim().toLowerCase();
      if (this.scope.kind === "platform" && email !== undefined) {
        throw new BetterAuthError("Platform email changes require the credential service");
      }
      await this.connection
        .update(authUser)
        .set({
          email,
          ...(this.scope.kind === "platform" && patch.twoFactorEnabled !== undefined
            ? {
                twoFactorEnabled: patch.twoFactorEnabled,
                credentialsVersion: sql`${authUser.credentialsVersion} + 1`,
              }
            : {}),
          emailVerified: patch.emailVerified ?? (email !== undefined ? false : undefined),
          phoneNumber: patch.phoneNumber,
          phoneNumberVerified: patch.phoneNumberVerified,
          syntheticEmail: patch.syntheticEmail,
          updatedAt: patch.updatedAt ?? new Date(),
        })
        .where(owned);
      const fields = profileFields(patch);
      if (Object.values(fields).some((value) => value !== undefined)) {
        await this.connection
          .update(profile)
          .set(fields)
          .where(and(eq(profile.realmId, this.realm), inArray(profile.id, ids)));
      }
      const updated = await this.read(ids);
      const previous = new Map(matches.map((row) => [row.id, row]));
      for (const row of updated) {
        const before = previous.get(row.id);
        const changedFields = before ? changedProjectionFields(before, row) : [];
        if (changedFields.length > 0) {
          observe?.({ userId: row.id, changedFields, updatedAt: row.updatedAt });
        }
        if (
          before &&
          (before.email !== row.email ||
            before.emailVerified !== row.emailVerified ||
            before.phoneNumber !== row.phoneNumber ||
            before.phoneNumberVerified !== row.phoneNumberVerified ||
            before.syntheticEmail !== row.syntheticEmail ||
            ("twoFactorEnabled" in before &&
              "twoFactorEnabled" in row &&
              before.twoFactorEnabled !== row.twoFactorEnabled))
        ) {
          await recordAuthEffect(this.connection, row.realmId, "account_changed", row.id);
        }
      }
      return updated;
    });
  }
}

// Explicit components win over the provider's display name. Admin sends an empty
// name until onboarding. A single-component social name has no last name.
function profileFields(input: Partial<Write>) {
  let { firstName, lastName } = input;
  if (firstName === undefined && lastName === undefined && typeof input.name === "string") {
    const [first, ...rest] = input.name.trim().split(/\s+/);
    firstName = first || null;
    lastName = rest.join(" ") || null;
  }
  return { firstName, lastName, socialImage: input.image };
}
