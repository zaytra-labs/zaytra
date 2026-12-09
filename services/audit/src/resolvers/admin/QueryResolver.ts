import { ApolloQuery, TypePolicy } from "@zaytra/graphql-resolver";
import type {
  AuditConnectionInput,
  AuditEntryWhere,
} from "../../repositories/AuditEntryRepository.js";
import type { AuditActivityConnectionInput } from "../../repositories/AuditActivityRepository.js";
import { decodeAuditEntryId } from "../../repositories/global-id-where-mappers.js";
import { AuditEntryConnectionResolver } from "./AuditEntryConnectionResolver.js";
import { AuditType } from "./AuditType.js";

interface EntryArgs {
  id: string;
}
interface ConnectionArgs {
  first?: number;
  after?: string;
  last?: number;
  before?: string;
  where?: AuditEntryWhere;
}
interface TimelineArgs {
  targetId: string;
  first?: number;
  after?: string;
  last?: number;
  before?: string;
}
interface ActivityLogArgs {
  entityId: string;
  first?: number;
  after?: string;
  last?: number;
  before?: string;
}

@ApolloQuery
export class QueryResolver extends AuditType<Record<string, never>> {
  auditQuery() {
    return this.resolvers.auditQuery({});
  }
}

@TypePolicy<AuditQueryResolver>({
  resource: "project.audit",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
})
export class AuditQueryResolver extends AuditType<Record<string, never>> {
  async auditEntry(args: EntryArgs) {
    const eventId = decodeAuditEntryId(args.id);
    const entry = await this.$ctx.loaders.auditEntry.load(eventId);
    return entry ? this.resolvers.auditEntry(eventId) : null;
  }

  async auditEntries(args: ConnectionArgs) {
    return this.resolvers.auditEntryConnection(this.connectionInput(args));
  }

  async timeline(args: TimelineArgs) {
    return this.resolvers.auditEntryConnection(
      this.connectionInput({
        first: args.first,
        after: args.after,
        last: args.last,
        before: args.before,
        targetId: args.targetId,
      }),
    );
  }

  async activityLog(args: ActivityLogArgs) {
    return this.resolvers.auditActivityConnection({
      ...args,
      organizationId: this.$ctx.project.organizationId,
      projectId: this.$ctx.project.id,
    } satisfies AuditActivityConnectionInput);
  }

  private connectionInput(args: ConnectionArgs & { targetId?: string }): AuditConnectionInput {
    return {
      ...args,
      organizationId: this.$ctx.project.organizationId,
      projectId: this.$ctx.project.id,
    };
  }
}
