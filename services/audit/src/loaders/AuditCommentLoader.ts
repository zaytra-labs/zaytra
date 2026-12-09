import DataLoader from "dataloader";
import type { Repository } from "../repositories/Repository.js";
import type { AuditCommentRecord } from "../repositories/models/index.js";

export class AuditCommentLoader {
  readonly comment: DataLoader<string, AuditCommentRecord | null>;

  constructor(repository: Repository, organizationId: string, projectId: string) {
    this.comment = new DataLoader<string, AuditCommentRecord | null>(async (ids) => {
      const comments = await repository.comments.findByIds(ids, organizationId, projectId);
      const commentsById = new Map(comments.map((comment) => [comment.id, comment]));
      return ids.map((id) => commentsById.get(id) ?? null);
    });
  }
}
