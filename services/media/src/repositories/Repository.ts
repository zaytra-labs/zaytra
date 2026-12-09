import { UrlUploadJobRepository } from "./UrlUploadJobRepository.js";
import { TransactionManager, type DrizzleDataSource } from "@zaytra/service-runtime";
import type { Database } from "../infrastructure/db/database";
import { AssetGroupRepository } from "./AssetGroupRepository";
import { BucketRepository } from "./BucketRepository";
import { FileRepository } from "./FileRepository";
import { FileDeletionStateRepository } from "./FileDeletionStateRepository";
import { S3ObjectRepository } from "./S3ObjectRepository";
import { ExternalMediaRepository } from "./ExternalMediaRepository";
import { UploadSessionRepository } from "./UploadSessionRepository";
import { BucketRotationLogRepository } from "./BucketRotationLogRepository";
import { FileBackRefRepository } from "./FileBackRefRepository";
import { CdnConfigurationRepository } from "./CdnConfigurationRepository.js";
import { CdnRoutingRuleRepository } from "./CdnRoutingRuleRepository.js";
import { MediaSourceRepository } from "./MediaSourceRepository.js";

export interface RepositoryConfig {
  db: Database;
  dbosDataSource: DrizzleDataSource<Database>;
}

/**
 * Repository aggregator for media service.
 */
export class Repository {
  public readonly urlUploadJob: UrlUploadJobRepository;
  public readonly assetGroup: AssetGroupRepository;
  public readonly bucket: BucketRepository;
  public readonly file: FileRepository;
  public readonly fileDeletionState: FileDeletionStateRepository;
  public readonly fileBackRef: FileBackRefRepository;
  public readonly s3Object: S3ObjectRepository;
  public readonly externalMedia: ExternalMediaRepository;
  public readonly uploadSession: UploadSessionRepository;
  public readonly bucketRotationLog: BucketRotationLogRepository;
  public readonly cdnConfiguration: CdnConfigurationRepository;
  public readonly cdnRoutingRule: CdnRoutingRuleRepository;
  public readonly mediaSource: MediaSourceRepository;
  public readonly txManager: TransactionManager<Database>;
  public readonly dbosDataSource: DrizzleDataSource<Database>;

  private constructor(
    assetGroup: AssetGroupRepository,
    bucket: BucketRepository,
    file: FileRepository,
    fileDeletionState: FileDeletionStateRepository,
    fileBackRef: FileBackRefRepository,
    s3Object: S3ObjectRepository,
    externalMedia: ExternalMediaRepository,
    uploadSession: UploadSessionRepository,
    bucketRotationLog: BucketRotationLogRepository,
    cdnConfiguration: CdnConfigurationRepository,
    cdnRoutingRule: CdnRoutingRuleRepository,
    mediaSource: MediaSourceRepository,
    txManager: TransactionManager<Database>,
    dbosDataSource: DrizzleDataSource<Database>,
  ) {
    this.urlUploadJob = new UrlUploadJobRepository(txManager);
    this.assetGroup = assetGroup;
    this.bucket = bucket;
    this.file = file;
    this.fileDeletionState = fileDeletionState;
    this.fileBackRef = fileBackRef;
    this.s3Object = s3Object;
    this.externalMedia = externalMedia;
    this.uploadSession = uploadSession;
    this.bucketRotationLog = bucketRotationLog;
    this.cdnConfiguration = cdnConfiguration;
    this.cdnRoutingRule = cdnRoutingRule;
    this.mediaSource = mediaSource;
    this.txManager = txManager;
    this.dbosDataSource = dbosDataSource;
  }

  /**
   * Create Repository with database instance
   */
  static async create(config: RepositoryConfig): Promise<Repository> {
    const { db, dbosDataSource } = config;

    // Create transaction manager
    const txManager = TransactionManager.forService("media", db);

    // Create repositories
    const assetGroup = new AssetGroupRepository(db, txManager);
    const bucket = new BucketRepository(db, txManager);
    const file = new FileRepository(db, txManager);
    const fileDeletionState = new FileDeletionStateRepository(db, txManager);
    const fileBackRef = new FileBackRefRepository(db, txManager);
    const s3Object = new S3ObjectRepository(db, txManager);
    const externalMedia = new ExternalMediaRepository(db, txManager);
    const uploadSession = new UploadSessionRepository(db);
    const bucketRotationLog = new BucketRotationLogRepository(db);
    const cdnConfiguration = new CdnConfigurationRepository(db, txManager);
    const cdnRoutingRule = new CdnRoutingRuleRepository(db, txManager);
    const mediaSource = new MediaSourceRepository(db, txManager);

    return new Repository(
      assetGroup,
      bucket,
      file,
      fileDeletionState,
      fileBackRef,
      s3Object,
      externalMedia,
      uploadSession,
      bucketRotationLog,
      cdnConfiguration,
      cdnRoutingRule,
      mediaSource,
      txManager,
      dbosDataSource,
    );
  }
}
