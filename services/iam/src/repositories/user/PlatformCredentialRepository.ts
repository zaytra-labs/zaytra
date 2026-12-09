import { InvalidationScope, iamTags } from "@zaytra/cache";
import { TransactionManager } from "@zaytra/service-runtime";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { and, eq, gt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "../../infrastructure/db/database.js";
import { account, session, user } from "../models/auth.js";

const changeSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("email"),
    currentPassword: z.string().min(1).max(128),
    newEmail: z
      .string()
      .trim()
      .email()
      .max(254)
      .transform((email) => email.toLowerCase()),
  }),
  z.object({
    kind: z.literal("password"),
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(8).max(128),
  }),
]);
export type PlatformCredentialChange = z.input<typeof changeSchema>;
export interface PlatformCredentialResult {
  success: boolean;
  userId?: string;
  userErrors: { code: string; message: string; field: string[] | null }[];
}

/**
 * Secrets are not passed to DBOS: the password check and the write run in a single SQL transaction.
 */
export class PlatformCredentialRepository {
  constructor(
    private readonly db: Database,
    private readonly txManager: TransactionManager<Database> = TransactionManager.forService(
      "iam",
      db,
    ),
  ) {}

  async change(
    userId: string,
    sessionId: string | null,
    input: PlatformCredentialChange,
  ): Promise<PlatformCredentialResult> {
    if (!userId || !sessionId) {
      return failure("UNAUTHORIZED", "An active platform session is required");
    }
    const parsed = changeSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        userErrors: parsed.error.issues.map((issue) => ({
          code: "INVALID_INPUT",
          message: "Invalid credential input",
          field: issue.path.map(String),
        })),
      };
    }
    const change = parsed.data;
    const passwordHash =
      change.kind === "password" ? await hashPassword(change.newPassword) : undefined;
    let result: PlatformCredentialResult;
    try {
      result = await this.txManager.run(async () => {
        const tx = this.txManager.getConnection();
        // A single lock order for all credential changes of one user.
        const [currentUser] = await tx.select().from(user).where(eq(user.id, userId)).for("update");
        const [activeSession] = await tx
          .select({ id: session.id })
          .from(session)
          .where(
            and(
              eq(session.id, sessionId),
              eq(session.userId, userId),
              gt(session.expiresAt, new Date()),
            ),
          )
          .for("update");
        if (!currentUser || !activeSession) {
          return failure("UNAUTHORIZED", "An active platform session is required");
        }
        const [credential] = await tx
          .select()
          .from(account)
          .where(and(eq(account.userId, userId), eq(account.providerId, "credential")))
          .for("update");
        if (
          !credential?.password ||
          !(await verifyPassword({ hash: credential.password, password: change.currentPassword }))
        ) {
          return failure("INVALID_CREDENTIALS", "Current password is incorrect", "currentPassword");
        }
        if (change.kind === "email") {
          if (currentUser.email.toLowerCase() === change.newEmail) {
            return failure("EMAIL_UNCHANGED", "New email must be different", "newEmail");
          }
          const [existing] = await tx
            .select({ id: user.id })
            .from(user)
            .where(sql`lower(${user.email}) = ${change.newEmail}`)
            .limit(1);
          if (existing) {
            return failure("EMAIL_ALREADY_EXISTS", "Email is already in use", "newEmail");
          }
          await tx
            .update(user)
            .set({ email: change.newEmail, emailVerified: false, updatedAt: new Date() })
            .where(eq(user.id, userId));
        } else {
          await tx
            .update(account)
            .set({ password: passwordHash!, updatedAt: new Date() })
            .where(eq(account.id, credential.id));
        }
        await tx.delete(session).where(and(eq(session.userId, userId), ne(session.id, sessionId)));
        // The user tag version changes in the same transaction as the credentials.
        InvalidationScope.touch(iamTags.user(userId));
        return { success: true, userId, userErrors: [] };
      });
    } catch (error) {
      // The unique index remains the arbiter when the same email is chosen concurrently.
      const cause = error as { cause?: { code?: string }; code?: string };
      if (change.kind === "email" && (cause.code === "23505" || cause.cause?.code === "23505")) {
        return failure("EMAIL_ALREADY_EXISTS", "Email is already in use", "newEmail");
      }
      throw error;
    }
    return result;
  }
}
function failure(code: string, message: string, field?: string): PlatformCredentialResult {
  return { success: false, userErrors: [{ code, message, field: field ? [field] : null }] };
}
