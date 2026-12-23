import DataLoader from "dataloader";
import type {
  FileDeletionState,
  MediaSource,
  File,
  CdnConfiguration,
  CdnRoutingRule,
} from "../repositories/models/index.js";
import type { Repository } from "../repositories/index.js";
import { FileLoader } from "./FileLoader.js";
import { S3ObjectLoader } from "./S3ObjectLoader.js";
import { ExternalMediaLoader } from "./ExternalMediaLoader.js";
import { FileUsageLoader } from "./FileUsageLoader.js";
import type { FileAccessScope } from "../repositories/FileRepository.js";

/** `preparedFile` is null when the relation points outside the asset group of its parent. */
export type PreparedMediaSource = MediaSource & { preparedFile: File | null };

/**
 * Loader - aggregates all data loaders for Media service
 * Create new instance per request for proper batching
 */
export class Loader {
  public readonly file: FileLoader["file"];
  public readonly projectFile: FileLoader["projectFile"];
  public readonly fileAny: FileLoader["fileAny"];
  public readonly fileUsage: FileUsageLoader["usage"];
  public readonly s3Object: S3ObjectLoader["s3Object"];
  public readonly externalMedia: ExternalMediaLoader["externalMedia"];

  readonly state: DataLoader<string, FileDeletionState | null>;
  readonly sources: DataLoader<string, PreparedMediaSource[]>;
  readonly delivery: DataLoader<
    string,
    { rules: CdnRoutingRule[]; configurations: CdnConfiguration[] }
  >;

  invalidate() {
    for (const loader of [
      this.file,
      this.projectFile,
      this.fileAny,
      this.fileUsage,
      this.s3Object,
      this.externalMedia,
      this.state,
      this.sources,
      this.delivery,
    ]) {
      loader.clearAll();
    }
  }

  constructor(repository: Repository, scope: FileAccessScope) {
    this.state = new DataLoader<string, FileDeletionState | null>(async (ids) => {
      const states = await repository.fileDeletionState.findByFileIds([...ids]);
      return ids.map((id) => states.get(id) ?? null);
    });
    this.sources = new DataLoader<string, PreparedMediaSource[]>(async (ids) => {
      const sourceMap = new Map<string, PreparedMediaSource[]>();
      for (const row of await repository.mediaSource.getByMediaFileIds(ids)) {
        const list = sourceMap.get(row.mediaFileId) ?? [];
        list.push(row);
        sourceMap.set(row.mediaFileId, list);
      }
      return ids.map((id) => sourceMap.get(id) ?? []);
    });
    this.delivery = new DataLoader<
      string,
      { rules: CdnRoutingRule[]; configurations: CdnConfiguration[] }
    >((ids) =>
      Promise.all(
        ids.map(async (id) => {
          const [rules, configurations] = await Promise.all([
            repository.cdnRoutingRule.getEnabled(id),
            repository.cdnConfiguration.getAll(id),
          ]);
          return { rules, configurations };
        }),
      ),
    );
    const fileLoader = new FileLoader(repository, scope);
    const fileUsageLoader = new FileUsageLoader(repository);
    const s3ObjectLoader = new S3ObjectLoader(repository);
    const externalMediaLoader = new ExternalMediaLoader(repository);

    this.file = fileLoader.file;
    this.projectFile = fileLoader.projectFile;
    this.fileAny = fileLoader.fileAny;
    this.fileUsage = fileUsageLoader.usage;
    this.s3Object = s3ObjectLoader.s3Object;
    this.externalMedia = externalMediaLoader.externalMedia;
  }
}
