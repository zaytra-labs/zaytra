import { BaseType, createExecutor } from "@zaytra/graphql-resolver";
import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  type GlobalIdType,
} from "@zaytra/graphql-global-id";
import type { SmtpConnectionScope } from "../../../connections/index.js";
import type { SmtpResolverContext } from "./context.js";
import type { SmtpResolverRegistry } from "./ResolverRegistry.js";

export abstract class SmtpType<TValue, TData = unknown> extends BaseType<
  TValue,
  TData,
  SmtpResolverContext,
  SmtpResolverRegistry
> {
  static executor = createExecutor<SmtpResolverContext>({});

  protected get scope(): SmtpConnectionScope {
    return {
      installationId: this.$ctx.app.installationId,
      organizationId: this.$ctx.app.organizationId,
      projectId: this.$ctx.app.projectId,
    };
  }

  protected encodeId(id: string, type: GlobalIdType): string {
    return encodeGlobalIdByType(id, type);
  }

  protected decodeId(globalId: string, type: GlobalIdType): string {
    return decodeGlobalIdByType(globalId, type);
  }
}
