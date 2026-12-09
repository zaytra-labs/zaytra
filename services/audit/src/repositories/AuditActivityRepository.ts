import {
  createQuery,
  createRelayQuery,
  type InferRelayInput,
  type PageInfo,
} from "@zaytra/drizzle-query";
import { auditActivityListView } from "./models/index.js";
import { decodeAuditIdentity } from "./global-id-where-mappers.js";
import { BaseRepository } from "./BaseRepository.js";

const auditActivityRelayQuery = createRelayQuery(
  createQuery(auditActivityListView).include(["activityId"]).maxLimit(100).defaultLimit(50),
  { name: "auditActivity", tieBreaker: "activityId" },
);

type AuditActivityRelayInput = InferRelayInput<typeof auditActivityRelayQuery>;

export interface AuditActivityConnectionInput {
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
    const entity = decodeAuditIdentity(input.entityId);
    const scope = {
      organizationId: { _eq: input.organizationId },
      projectId: { _eq: input.projectId },
      entityType: { _eq: entity.type },
      entityId: { _eq: entity.id },
    };
    const relayInput: AuditActivityRelayInput = {
      first: input.first ?? (input.last == null ? 50 : undefined),
      after: input.after ?? undefined,
      last: input.last ?? undefined,
      before: input.before ?? undefined,
      scope,
      orderBy: [{ field: "occurredAt", direction: "desc" }],
      filters: {
        organizationId: input.organizationId,
        projectId: input.projectId,
        entityId: input.entityId,
      },
    };
    const [result, totalCount] = await Promise.all([
      auditActivityRelayQuery.execute(this.connection, relayInput),
      auditActivityRelayQuery.count(this.connection, { scope }),
    ]);
    return {
      edges: result.edges.map((edge) => ({
        cursor: edge.cursor,
        nodeId: edge.node.activityId,
      })),
      pageInfo: result.pageInfo,
      totalCount,
    };
  }
}
