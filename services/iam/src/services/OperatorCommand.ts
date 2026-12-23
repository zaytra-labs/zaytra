import { z } from "zod";
import type { WorkflowAuthorizationContext } from "@zaytra/service-runtime";
import type { Repository } from "../repositories/Repository.js";
import { reason } from "./lifecycle/contracts.js";
import {
  type Capture,
  cancelOperatorInvitation,
  inviteOperator,
  queueTestMail,
  revokeOperator,
  setPlatformBlock,
} from "../repositories/user/operatorAccess.js";

const targetId = z.string().min(1).max(512);
const command = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("invite"),
    targetId,
    role: z.string().min(1).max(64),
    purpose: reason,
    expiresInHours: z.number().int().min(1).max(8760).nullable(),
  }),
  z.strictObject({ action: z.literal("cancelInvitation"), targetId }),
  z.strictObject({ action: z.literal("revoke"), targetId }),
  z.strictObject({ action: z.literal("block"), targetId, blocked: z.boolean() }),
  z.strictObject({ action: z.literal("testMail") }),
]);

export type OperatorCommand = z.infer<typeof command>;

export async function applyOperatorCommand(
  repository: Repository,
  auth: Extract<WorkflowAuthorizationContext, { kind: "operator" }>,
  raw: OperatorCommand,
  capture: Capture,
) {
  const input = command.parse(raw);
  const { txManager, user } = repository;
  switch (input.action) {
    case "invite":
      await inviteOperator(txManager, auth, input.targetId, input, capture);
      break;
    case "cancelInvitation":
      return cancelOperatorInvitation(txManager, auth, input.targetId, capture);
    case "revoke":
      return revokeOperator(txManager, auth, input.targetId, capture);
    case "block":
      return setPlatformBlock(txManager, user, auth, input.targetId, input.blocked, capture);
    case "testMail":
      await queueTestMail(txManager, auth, capture);
      break;
  }
  return true;
}
