import { timestampFields } from "@zaytra/graphql-admin-foundation";
import { epochMicroseconds } from "@zaytra/drizzle-query/time";
import { AdmissionDenied, lifecycleQueries, lifecycleMutations } from "./lifecycle.js";
import { startOwnership } from "../../services/ownershipRequest.js";
import { organizationGlobalId } from "../../resolvers/admin/organizationGlobalId.js";
import { GlobalIdEntity, encodeGlobalIdByType } from "@zaytra/graphql-global-id";
import { platformSecurityAudit } from "../http/application-auth/securityAudit.js";
import { identifyAuthActor } from "../../services/ApplicationAuthAuditService.js";
import { reason } from "../../services/lifecycle/contracts.js";
import { operatorSdl } from "./schema.js";
import {
  opsRequestHash,
  requireOperatorContext,
  OPERATOR_CONTEXT_HEADER,
  type OperatorContext,
} from "@zaytra/request-context";
import { resolveOperatorContext, signOperatorContext } from "../../services/OperatorContext.js";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { buildSubgraphSchema } from "@apollo/subgraph";
import type { FastifyPluginAsync } from "fastify";
import { graphql, Kind, parse } from "graphql";
import { z } from "zod";
import { AuthorizationError, type WorkflowAuthorizationContext } from "@zaytra/service-runtime";
import { readPlatformUserId, platformUserId } from "../../auth/platformUserId.js";
import type { Kernel } from "../../kernel/Kernel.js";
import type { ActiveApplicationTokenValidationResult } from "../../services/ApplicationTokenValidationService.js";
import { ApplicationAuthRateLimitError } from "../../services/ApplicationAuthRateLimiter.js";
import {
  canGrant,
  hasFreshOperatorSession,
  hasOperatorAssignment,
  hasPendingOperatorInvitation,
  listOperators,
  organizationDirectory,
  operatorProfile,
} from "../../repositories/user/operatorAccess.js";

type Operator = Extract<WorkflowAuthorizationContext, { kind: "operator" }>;
interface Context {
  kernel: Kernel;
  auth: Operator;
  profile: NonNullable<Awaited<ReturnType<typeof operatorProfile>>>;
}

const target = z.string().trim().min(1).max(1024).transform(readPlatformUserId);

async function submit(
  { kernel, auth, profile }: Context,
  command: Parameters<Kernel["runOperatorCommand"]>[1],
) {
  const capability = command.action === "block" ? "users:block" : "operators:manage";
  if (
    !profile.capabilities.includes(capability) ||
    (command.action === "block" && command.targetId === auth.subject) ||
    (command.action === "invite" && !canGrant(auth.subject, command.targetId, command)) ||
    (command.action === "block" &&
      !profile.capabilities.includes("operators:manage") &&
      (await hasOperatorAssignment(kernel.repository.txManager.getConnection(), command.targetId)))
  ) {
    throw new AdmissionDenied(
      "targetId" in command ? "user:" + command.targetId : "operator-directory",
      command.action,
    );
  }
  if (command.action === "invite") {
    // The approval is on record before the invitation exists.
    const period = command.expiresInHours === null ? "permanent" : command.expiresInHours + " h";
    await kernel.recordPlatformAction({
      actionId: randomUUID(),
      actorId: auth.subject,
      role: profile.role,
      roleEpoch: profile.epoch,
      action: "operators.invite",
      target: "user:" + command.targetId,
      reason: `${command.role}, ${period}: ${command.purpose}`,
      result: "ALLOWED",
    });
  }
  return kernel.runOperatorCommand(auth, command);
}

const opsModule = {
  typeDefs: parse(operatorSdl),
  resolvers: {
    Assignment: timestampFields("assignedAt", "expiresAt"),
    TenantHold: timestampFields("changedAt"),
    TenantDeletion: timestampFields("cutoffAt", "purgeDeadlineAt"),
    TenantChange: timestampFields("cutoffAt", "purgeDeadlineAt"),
    Query: {
      ...lifecycleQueries,
      organizationDirectory: async (
        _: unknown,
        { search }: { search?: string },
        { kernel, profile, auth }: Context,
      ) => {
        if (!profile.capabilities.includes("directory:read")) {
          throw new AdmissionDenied("organization-directory", "read");
        }
        await kernel.recordPlatformAction({
          actionId: randomUUID(),
          actorId: auth.subject,
          role: profile.role,
          roleEpoch: profile.epoch,
          action: "organizations.list",
          target: "organization-directory",
          reason: "Review organization capacity",
          result: "ALLOWED",
        });
        const q = (search ?? "").trim().slice(0, 1024);
        let ownerId: string | null = null;
        try {
          ownerId = readPlatformUserId(q);
        } catch {
          /* Free text is a literal handle or display name. */
        }
        const rows = await organizationDirectory(
          kernel.repository.txManager,
          auth,
          q,
          ownerId,
        ).catch((error) => {
          if (error instanceof Error && error.message === "OPERATOR_ACCESS_DENIED") {
            throw new AdmissionDenied("organization-directory", "read");
          }
          throw error;
        });
        return rows.map((row) => ({
          ...row,
          id: encodeGlobalIdByType(
            row.id,
            row.state === "INVITED" ? "OwnerInvitation" : GlobalIdEntity.Organization,
          ),
          owner: row.owner ? platformUserId(row.owner) : null,
        }));
      },
      operatorExtensions: (_: unknown, __: unknown, { kernel, profile }: Context) =>
        kernel
          .getServices()
          .broker.call("apps.operatorExtensions", { capabilities: profile.capabilities }),
      currentOperator: (_: unknown, __: unknown, { auth, profile }: Context) => ({
        userId: platformUserId(auth.subject),
        role: profile.role,
        capabilities: profile.capabilities,
      }),
      operators: async (
        _: unknown,
        { after }: { after?: string | null },
        { kernel, auth, profile }: Context,
      ) => {
        if (!profile.capabilities.includes("operators:manage")) {
          throw new AdmissionDenied("operator-directory", "list");
        }
        const cursor = after == null ? undefined : target.parse(after);
        await kernel.recordPlatformAction({
          actionId: randomUUID(),
          actorId: auth.subject,
          role: profile.role,
          roleEpoch: profile.epoch,
          action: "operators.list",
          target: "operator-directory",
          reason: "Review operator assignments",
          result: "ALLOWED",
        });
        // Recheck the grant and epoch after the remote acknowledgement, before reading rows.
        const rows = await listOperators(kernel.repository.txManager, auth, cursor);
        return rows.map(({ approverIsUser, ...row }) => ({
          ...row,
          userId: platformUserId(row.userId),
          // The deployment operator who bootstrapped the first Owner is not a platform user.
          approvedBy: approverIsUser ? platformUserId(row.approvedBy) : row.approvedBy,
        }));
      },
    },
    Mutation: {
      ...lifecycleMutations,
      inviteOwner: (
        _: unknown,
        {
          commandKey,
          ...fields
        }: {
          commandKey: string;
          email: string;
          handle: string;
          displayName: string;
          profileCode: string;
        },
        { kernel, auth, profile }: Context,
      ) => {
        if (!profile.capabilities.includes("owners:invite")) {
          throw new AdmissionDenied("owner-invitations", "invite");
        }
        return startOwnership(kernel, auth, { kind: "invite", ...fields }, commandKey);
      },
      initiateOwnership: (
        _: unknown,
        a: Record<string, string>,
        { kernel, auth, profile }: Context,
      ) => {
        if (!profile.capabilities.includes("ownership:transfer")) {
          throw new AdmissionDenied("ownership-proposals", "propose");
        }
        return startOwnership(
          kernel,
          auth,
          {
            kind: "propose",
            target: organizationGlobalId(a.organizationId, GlobalIdEntity.Organization),
            recipient: target.parse(a.recipientId),
          },
          a.commandKey,
        );
      },
      inviteOperator: (
        _: unknown,
        {
          userId,
          role,
          purpose,
          expiresInHours,
        }: { userId: string; role: string; purpose: string; expiresInHours?: number | null },
        ctx: Context,
      ) =>
        submit(ctx, {
          action: "invite",
          targetId: target.parse(userId),
          role: z.string().min(1).max(64).parse(role),
          purpose: reason.parse(purpose),
          expiresInHours: expiresInHours ?? null,
        }),
      cancelOperatorInvitation: (_: unknown, { userId }: { userId: string }, ctx: Context) =>
        submit(ctx, { action: "cancelInvitation", targetId: target.parse(userId) }),
      setPlatformUserBlocked: (
        _: unknown,
        { userId, blocked }: { userId: string; blocked: boolean },
        ctx: Context,
      ) => submit(ctx, { action: "block", targetId: target.parse(userId), blocked }),
      testSystemMail: (_: unknown, __: unknown, ctx: Context) =>
        submit(ctx, { action: "testMail" }),
      revokeOperator: (_: unknown, { userId }: { userId: string }, ctx: Context) =>
        submit(ctx, { action: "revoke", targetId: target.parse(userId) }),
    },
  },
};

export const opsSchema = buildSubgraphSchema([opsModule] as Parameters<
  typeof buildSubgraphSchema
>[0]);

function authority(token: ActiveApplicationTokenValidationResult) {
  return {
    subject: token.userId,
    sessionId: token.sessionId,
    admittedAt: Date.now(),
    grant: {
      id: token.tokenFamilyId,
      scopes: token.scopes,
      expiresAt: Number(epochMicroseconds(token.expiresAt) / 1000n),
      expirySource: token.expirySource,
    },
  };
}

const operation = z
  .object({
    query: z.string().min(1).max(8192),
    variables: z.record(z.string(), z.unknown()).optional(),
    operationName: z.string().max(128).optional(),
  })
  .strict();

/** Every Ops write needs a recent sign-in. A document that cannot be parsed never reaches a service. */
function isMutation(query: string) {
  return parse(query, { noLocation: true, maxTokens: 2000 }).definitions.some(
    (item) => item.kind === Kind.OPERATION_DEFINITION && item.operation === "mutation",
  );
}

export const opsPlugin: FastifyPluginAsync<{ kernel: Kernel; gatewayKey: string }> = async (
  app,
  { kernel, gatewayKey },
) => {
  const expected = Buffer.from(gatewayKey);
  if (expected.length < 32) {
    throw new Error("Ops gateway key required");
  }
  const audited = platformSecurityAudit(app, kernel);
  app.post(
    "/internal/ops/context",
    { bodyLimit: 24576 },
    audited("operator_admission", async (request, reply) => {
      reply.header("cache-control", "no-store");
      const provided = Buffer.from(String(request.headers["x-ops-gateway"] ?? ""));
      if (provided.length !== expected.length || !timingSafeEqual(expected, provided)) {
        return reply.code(403).send();
      }
      const input = z
        .strictObject({
          service: z.string().regex(/^[a-z][a-z0-9-]*$/),
          body: operation,
          target: z
            .strictObject({
              organizationId: z
                .string()
                .max(512)
                .transform((value, ctx) => {
                  if (z.uuid().safeParse(value).success) {
                    return value;
                  }
                  try {
                    return z.uuid().parse(organizationGlobalId(value, GlobalIdEntity.Organization));
                  } catch {
                    ctx.addIssue({ code: "custom", message: "Invalid organization target" });
                    return z.NEVER;
                  }
                }),
              projectId: z.uuid().optional(),
            })
            .optional(),
        })
        .safeParse(request.body);
      if (!input.success) {
        return reply.code(400).send();
      }
      const bearer = /^Bearer (\S+)$/.exec(request.headers.authorization ?? "")?.[1];
      if (!bearer) {
        return reply.code(401).send();
      }
      const token = await kernel.applicationTokenValidation.validateOperatorAccessToken(bearer);
      if (token.status !== "active") {
        if (token.status === "invalid" && token.reasonCategory === "expired") {
          reply.header("x-zaytra-execution", "expired-before-execution");
        }
        return reply.code(token.status === "unavailable" ? 503 : 401).send();
      }
      identifyAuthActor(token.realm.id, token.userId);
      const profile = await operatorProfile(
        kernel.repository.txManager.getConnection(),
        token.userId,
      );
      if (!profile || profile.epoch !== token.operatorEpoch) {
        return reply.code(403).send();
      }
      const { service, target, body } = input.data;
      let mutation: boolean;
      try {
        mutation = isMutation(body.query);
      } catch {
        return reply.code(400).send();
      }
      const freshSignIn = await hasFreshOperatorSession(
        kernel.repository.txManager.getConnection(),
        token.userId,
        token.sessionId,
      );
      if (mutation && !freshSignIn) {
        return reply.code(403).send({ error: "reauthentication_required" });
      }
      const claims: OperatorContext = {
        ...authority(token),
        kind: "operator",
        mode: "OPERATOR",
        roleEpoch: profile.epoch,
        role: profile.role,
        capabilities: profile.capabilities,
        service,
        aud: "urn:zaytra:ops",
        instanceId: kernel.workflow.instanceId,
        requestHash: opsRequestHash(body),
        freshSignIn,
        expiresAt: Math.min(Date.now() + 15000, Number(epochMicroseconds(token.expiresAt) / 1000n)),
        ...(target ? { target } : {}),
      };
      return reply.send({ token: signOperatorContext(gatewayKey, claims), body });
    }),
  );

  app.post("/internal/ops/graphql", { bodyLimit: 16384 }, async (request, reply) => {
    reply.header("cache-control", "no-store");
    const input = operation.safeParse(request.body);
    if (!input.success) {
      return reply.code(400).send();
    }
    let claims: OperatorContext;
    try {
      claims = await requireOperatorContext(
        request.headers[OPERATOR_CONTEXT_HEADER],
        "iam",
        input.data,
        (proof) => resolveOperatorContext(kernel, gatewayKey, "iam", proof),
      );
    } catch (error) {
      return reply
        .code(error instanceof Error && error.message === "OPERATOR_ACCESS_DENIED" ? 403 : 503)
        .send();
    }
    const { subject, sessionId, admittedAt, grant, roleEpoch, mode, kind, target } = claims;
    const auth: Operator = {
      kind,
      subject,
      sessionId,
      admittedAt,
      grant,
      roleEpoch,
      mode,
    };
    if (target) {
      return reply.code(403).send();
    }
    const profile = { epoch: roleEpoch, role: claims.role, capabilities: claims.capabilities };
    const result = await graphql({
      schema: opsSchema,
      source: input.data.query,
      variableValues: input.data.variables,
      operationName: input.data.operationName,
      contextValue: { kernel, auth, profile },
    });
    let accessDenied = false;
    for (const error of result.errors ?? []) {
      const denied = error.originalError;
      if (!(denied instanceof AdmissionDenied)) {
        continue;
      }
      accessDenied = true;
      try {
        await kernel.recordPlatformAction({
          actionId: randomUUID(),
          actorId: auth.subject,
          role: profile.role,
          roleEpoch: profile.epoch,
          action: "operators.accessDenied",
          target: denied.target,
          reason: "Admission denied for " + denied.operation,
          result: "DENIED",
        });
      } catch {
        request.log.error("Unable to record denied operator access");
        return reply.code(503).send({ errors: [{ message: "Audit delivery failed" }] });
      }
    }
    if (result.errors) {
      return reply
        .code(accessDenied ? 403 : 200)
        .send({ errors: [{ message: "Operation rejected" }] });
    }
    return reply.send(result);
  });

  // Acceptance uses the recipient's account before the first Ops login.
  app.post(
    "/auth/platform/operator-invitations/accept",
    { bodyLimit: 1024 },
    audited("operator_invitation_accept", async (request, reply) => {
      reply.header("cache-control", "no-store");
      const body = z.object({ invitationId: z.uuid() }).strict().safeParse(request.body);
      const bearer = /^Bearer (\S+)$/.exec(request.headers.authorization ?? "")?.[1];
      if (!bearer) {
        return reply.code(401).send();
      }
      if (!body.success) {
        return reply.code(400).send();
      }
      const token = await kernel.applicationTokenValidation.validateAdminAccessToken(bearer);
      if (token.status !== "active") {
        return reply.code(token.status === "unavailable" ? 503 : 401).send();
      }
      identifyAuthActor(token.realm.id, token.userId);
      if (!token.scopes.includes("account.credentials.write")) {
        return reply.code(403).send();
      }
      try {
        const { realm, secretKeyVersion } = await kernel.authRealms.resolve({ kind: "platform" });
        await kernel.applicationAuthRateLimiter.assertOperatorInvitation({
          realmId: realm.id,
          userId: token.userId,
          secret: kernel.applicationAuthSecrets.derivePurposeSecret(
            realm,
            secretKeyVersion,
            "rate-limit",
          ),
        });
        // Avoid queuing stale codes. The workflow rechecks and consumes the invitation under lock.
        if (
          !(await hasPendingOperatorInvitation(kernel.db, token.userId, body.data.invitationId))
        ) {
          return reply.code(403).send();
        }
        await kernel.runOperatorSetup(
          { invitationId: body.data.invitationId },
          { ...authority(token), kind: "account", mode: "TENANT" },
        );
        return reply.code(204).send();
      } catch (error) {
        if (error instanceof ApplicationAuthRateLimitError) {
          return reply
            .header("Retry-After", String(error.retryAfterSeconds))
            .code(error.statusCode)
            .send();
        }
        if (
          error instanceof AuthorizationError ||
          (error instanceof Error && error.message === "OPERATOR_ACCESS_DENIED")
        ) {
          return reply.code(403).send();
        }
        return reply.code(503).send();
      }
    }),
  );
};
