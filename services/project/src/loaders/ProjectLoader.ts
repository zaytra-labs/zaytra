import { createCachedLoader } from "@zaytra/graphql-resolver";
import { projectById } from "../cache/queries.js";
import DataLoader from "dataloader";
import type { AdminContextClaims } from "@zaytra/request-context";
import type { Project } from "../repositories/project/ProjectRepository.js";
import type { Repository } from "../repositories/Repository.js";

export class ProjectLoader {
  readonly project: DataLoader<string, Project | null>;

  constructor(repository: Repository, adminContext?: AdminContextClaims) {
    const organizationId = adminContext?.organizationId ?? undefined;
    // The key contains the verified organization.
    const cached = createCachedLoader<{ id: string; organizationId?: string }, Project | null>(
      projectById,
      async (keys) => {
        const items = await repository.project.getByIds(
          keys.map((key) => key.id),
          organizationId,
        );
        return keys.map((key) => items.find((item) => item.id === key.id) ?? null);
      },
    );
    this.project = new DataLoader<string, Project | null>(
      async (ids) => {
        if (!organizationId) {
          return ids.map(() => null);
        }
        return Promise.all(ids.map((id) => cached.load({ id, organizationId })));
      },
      { cache: false },
    );
  }
}
