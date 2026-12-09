import { AuditEntryConnectionResolver } from "./AuditEntryConnectionResolver.js";
import { AuditEntryResolver } from "./AuditEntryResolver.js";
import { AuditActivityConnectionResolver } from "./AuditActivityConnectionResolver.js";
import { AuditCommentResolver } from "./AuditCommentResolver.js";
import { AuditMutationResolver } from "./MutationResolver.js";
import { AuditQueryResolver } from "./QueryResolver.js";
import { createResolverRegistry } from "@zaytra/graphql-resolver";
import type { ServiceContext } from "../../context/types.js";

export const getResolverRegistry = createResolverRegistry<ServiceContext>()({
  auditEntry: AuditEntryResolver,
  auditComment: AuditCommentResolver,
  auditQuery: AuditQueryResolver,
  auditMutation: AuditMutationResolver,
  auditEntryConnection: AuditEntryConnectionResolver,
  auditActivityConnection: AuditActivityConnectionResolver,
});

export type ResolverRegistry = ReturnType<typeof getResolverRegistry>;
