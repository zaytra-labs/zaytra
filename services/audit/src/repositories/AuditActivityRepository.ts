import {
  createQuery,
  createRelayQuery,
  type InferRelayInput,
  type PageInfo,
} from "@zaytra/drizzle-query";
import { auditActivityListView } from "./models/index.js";
import { auditFilterId, decodeAuditIdentity } from "./global-id-where-mappers.js";
import { BaseRepository } from "./BaseRepository.js";

const auditActivityRelayQuery = createRelayQuery(
  createQuery(auditActivityListView).include(["activityId"]).maxLimit(100).defaultLimit(50),
  { name: "auditActivity", tieBreaker: "activityId" },
);

type AuditActivityRelayInput = InferRelayInput<typeof auditActivityRelayQuery>;

export interface AuditActivityConnectionInput {
  includeCount?: boolean;
  entityId: string;
  first?: number | null;
  after?: string | null;
  last?: number | null;
  before?: string | null;
  organizationId: string;
  projectId: string;
}

export interface AuditActivityConnectionResult {
  edges: Array<{ cursor: string; nodeId: string }>;
  pageInfo: PageInfo;
  totalCount: number;
}

export class AuditActivityRepository extends BaseRepository {
  async getConnection(input: AuditActivityConnectionInput): Promise<AuditActivityConnectionResult> {
    const entity = auditFilterId("entityId", input.entityId, decodeAuditIdentity);
    const scope = {
      organizationId: { _eq: input.organizationId },
      projectId: { _eq: input.projectId },
      entityType: { _eq: entity.type },
      entityId: { _eq: entity.id },
    };
    const relayInput: AuditActivityRelayInput = {
      first: input.first ?? undefined,
      after: input.after ?? undefined,
      last: input.last ?? undefined,
      before: input.before ?? undefined,
      scope,
      orderBy: [{ field: "occurredAt", direction: "desc" }],
      select: ["activityId"],
    };
    auditActivityRelayQuery.getSql(relayInput);
    return this.readPage(async () => {
      const result = await auditActivityRelayQuery.execute(this.connection, relayInput);
      const totalCount =
        input.includeCount === false
          ? 0
          : await auditActivityRelayQuery.count(this.connection, { scope });
      return {
        edges: result.edges.map((edge) => ({
          cursor: edge.cursor,
          nodeId: edge.node.activityId,
        })),
        pageInfo: result.pageInfo,
        totalCount,
      };
    });
  }
}
