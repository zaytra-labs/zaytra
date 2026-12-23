import DataLoader from "dataloader";
import type { Repository } from "../repositories/index.js";
import type { File } from "../repositories/models/index.js";
import type { FileAccessScope } from "../repositories/FileRepository.js";

/**
 * FileLoader - batch loads file data by ID
 */
export class FileLoader {
  public readonly file: DataLoader<string, File | null>;
  public readonly projectFile: DataLoader<string, File | null>;
  public readonly fileAny: DataLoader<string, File | null>;

  constructor(repository: Repository, scope: FileAccessScope) {
    const batch =
      (includeDeleted: boolean, access: FileAccessScope = scope) =>
      async (ids: readonly string[]) => {
        const files = await repository.file.findAccessibleByIds(ids, access, includeDeleted);
        const fileMap = new Map(files.map((f) => [f.id, f]));
        return ids.map((id) => fileMap.get(id) ?? null);
      };
    this.file = new DataLoader<string, File | null>(batch(false));
    this.projectFile = new DataLoader<string, File | null>(async (ids) => {
      const rows = await repository.file.findAccessibleByIds(ids, {
        projectId: scope.projectId,
        organizationId: scope.organizationId,
        projectOnly: true,
      });
      const files = new Map(rows.map((row) => [row.id, row]));
      return ids.map((id) => files.get(id) ?? null);
    });
    // A later position of a mutation can restore or delete the same file.
    this.fileAny = new DataLoader<string, File | null>(batch(true));
  }
}
