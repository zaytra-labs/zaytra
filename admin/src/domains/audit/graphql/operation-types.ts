import type {
  ApiAuditActor,
  ApiAuditChange,
  ApiAuditComment,
  ApiAuditCommentCreateInput,
  ApiAuditCommentCreatePayload,
  ApiAuditEntry,
  ApiAuditEntryWhereInput,
  ApiAuditOperation,
  ApiAuditSource,
  ApiAuditTarget,
  ApiAuditValue,
  ApiUser,
  ApiPageInfo,
} from "@/graphql/types";

export type AuditTimelineValue = Pick<ApiAuditValue, "state" | "value">;

export type AuditTimelineChange = Pick<ApiAuditChange, "kind" | "path"> & {
  before?: AuditTimelineValue | null;
  after?: AuditTimelineValue | null;
};

export type AuditTimelineOperation = Pick<ApiAuditOperation, "action" | "position" | "type"> & {
  target?: Pick<ApiAuditTarget, "id" | "type"> | null;
  changes: AuditTimelineChange[];
};

export type AuditTimelineEntry = Pick<
  ApiAuditEntry,
  | "action"
  | "command"
  | "id"
  | "occurredAt"
  | "commandId"
  | "groupId"
  | "eventType"
  | "scope"
  | "recordedAt"
  | "applications"
> & {
  actor: Pick<ApiAuditActor, "id" | "type"> & {
    user?:
      | (Pick<ApiUser, "email" | "firstName" | "id" | "lastName"> & {
          avatar?: { url: string } | null;
        })
      | null;
  };
  aggregate: Pick<ApiAuditTarget, "id" | "type">;
  operations: AuditTimelineOperation[];
  source: Pick<ApiAuditSource, "service" | "correlationId">;
};

export type AuditTimelineComment = Pick<ApiAuditComment, "createdAt" | "id" | "message"> & {
  __typename: "AuditComment";
  author: Pick<ApiAuditActor, "id" | "type"> & {
    user?:
      | (Pick<ApiUser, "firstName" | "id" | "lastName"> & {
          avatar?: { url: string } | null;
        })
      | null;
  };
  entity: Pick<ApiAuditTarget, "id" | "type">;
};

export type AuditTimelineItem =
  (AuditTimelineEntry & { __typename: "AuditEntry" }) | AuditTimelineComment;

export interface AuditTimelineConnection {
  canComment?: boolean;
  edges: Array<{ cursor: string; node: AuditTimelineItem }>;
  pageInfo: ApiPageInfo;
  totalCount: number;
}

export interface AuditTimelineQueryData {
  auditEntries?: AuditTimelineConnection;
  auditActivityLog?: AuditTimelineConnection;
}

export interface AuditTimelineQueryVariables {
  first: number;
  after?: string | null;
  entityId?: string;
  where?: ApiAuditEntryWhereInput | null;
}

export interface AuditCommentCreateMutationData {
  auditCommentCreate: ApiAuditCommentCreatePayload;
}

export interface AuditCommentCreateMutationVariables {
  input: ApiAuditCommentCreateInput;
}
