import { encodeGlobalIdByType } from "@zaytra/graphql-global-id";
import type { OperatorContext } from "@zaytra/request-context";
import type { Kernel } from "../../kernel/Kernel.js";
import {
  changeInstance,
  instanceChange,
  listNotices,
  permission,
  readInstance,
} from "../../kernel/Instance.js";
import { OperationsDenied } from "../endpoint.js";

export function instanceResolvers(kernel: Kernel) {
  function permit(operator: OperatorContext, capability: string) {
    if (operator.target || !operator.capabilities.includes(capability)) {
      throw new OperationsDenied(capability);
    }
  }
  async function submit(
    operator: OperatorContext,
    input: { kind: string; [key: string]: unknown },
    key: string,
  ) {
    permit(operator, input.kind === "setMaintenance" ? "maintenance:manage" : "settings:write");
    const change = instanceChange.parse(input);
    const capability = permission(change);
    try {
      return await changeInstance(kernel, operator, change, key);
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        (("code" in error &&
          ["FORBIDDEN", "OPERATOR_ACCESS_DENIED"].includes(String(error.code))) ||
          (error instanceof Error &&
            ["FORBIDDEN", "OPERATOR_ACCESS_DENIED"].includes(error.message)))
      ) {
        throw new OperationsDenied(capability);
      }
      throw error;
    }
  }
  return {
    Query: {
      async instanceSettings(_: unknown, __: unknown, operator: OperatorContext) {
        permit(operator, "settings:write");
        const { desired, installed, confirmedAt, error } = await readInstance(kernel);
        return {
          desired: { ...desired.settings, revision: desired.revision },
          installed: installed && { ...installed.settings, revision: installed.revision },
          confirmedAt: confirmedAt ? new Date(confirmedAt).toISOString() : null,
          error,
        };
      },
      async instanceNotices(_: unknown, __: unknown, operator: OperatorContext) {
        permit(operator, "settings:write");
        return (await listNotices(kernel)).map((item) => ({
          ...item,
          id: encodeGlobalIdByType(item.id, "InstanceNotice"),
          acceptedAt: item.acceptedAt ? new Date(item.acceptedAt).toISOString() : null,
        }));
      },
    },
    Mutation: {
      async updateInstanceSettings(
        _: unknown,
        args: { settings: unknown; commandKey: string },
        operator: OperatorContext,
      ) {
        return (
          await submit(
            operator,
            { kind: "updateInstanceSettings", settings: args.settings },
            args.commandKey,
          )
        ).revision;
      },
      async setMaintenance(
        _: unknown,
        { commandKey, ...fields }: { commandKey: string; maintenance: boolean; banner: string },
        operator: OperatorContext,
      ) {
        return (await submit(operator, { kind: "setMaintenance", ...fields }, commandKey)).revision;
      },
      async scheduleInstanceNotice(
        _: unknown,
        {
          commandKey,
          ...fields
        }: { commandKey: string; subject: string; text: string; sendAt: string },
        operator: OperatorContext,
      ) {
        const { noticeId } = await submit(
          operator,
          { kind: "scheduleInstanceNotice", ...fields },
          commandKey,
        );
        return encodeGlobalIdByType(noticeId!, "InstanceNotice");
      },
    },
  };
}
