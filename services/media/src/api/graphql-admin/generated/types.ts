import { LocaleCode } from '@zaytra/reference-data';
import type { GraphQLResolveInfo, GraphQLScalarType, GraphQLScalarTypeConfig } from 'graphql';
import type { ServiceContext } from '../../../context/types.js';
export type Maybe<T> = T | null;
export type InputMaybe<T> = Maybe<T>;
export type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
export type MakeOptional<T, K extends keyof T> = Omit<T, K> & { [SubKey in K]?: Maybe<T[SubKey]> };
export type MakeMaybe<T, K extends keyof T> = Omit<T, K> & { [SubKey in K]: Maybe<T[SubKey]> };
export type MakeEmpty<T extends { [key: string]: unknown }, K extends keyof T> = { [_ in K]?: never };
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
export type EnumResolverSignature<T, AllowedValues = any> = { [key in keyof T]?: AllowedValues };
export type RequireFields<T, K extends keyof T> = Omit<T, K> & { [P in K]-?: NonNullable<T[P]> };
/** All built-in and custom scalars, mapped to their actual values */
export type Scalars = {
  ID: { input: string; output: string; }
  String: { input: string; output: string; }
  Boolean: { input: boolean; output: boolean; }
  Int: { input: number; output: number; }
  Float: { input: number; output: number; }
  /** An arbitrary-size integer serialized as a decimal string. */
  BigInt: { input: string; output: string; }
  /** A Gregorian calendar date (YYYY-MM-DD) without a time zone. */
  CalendarDate: { input: string; output: string; }
  /** An instant with an explicit UTC offset. Results are UTC strings with six fractional digits. */
  DateTime: { input: string; output: string; }
  /** An arbitrary-precision signed decimal serialized as a string. */
  Decimal: { input: string; output: string; }
  /** A syntactically valid email address. */
  Email: { input: string; output: string; }
  /** A JSON-serializable value with secrets excluded. */
  JSON: { input: Record<string, unknown>; output: Record<string, unknown>; }
  /** A civil date and time with no offset. Results have six fractional digits. */
  LocalDateTime: { input: string; output: string; }
  /** An absolute RFC 3986 or RFC 3987 URL string. */
  URL: { input: string; output: string; }
  Upload: { input: Promise<import("graphql-upload-minimal").FileUpload>; output: never; }
  _FieldSet: { input: string; output: string; }
};

/** Filter operators for Boolean fields */
export type BooleanFilter = {
  /** Equals */
  _eq?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is null */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Not equals */
  _neq?: InputMaybe<Scalars['Boolean']['input']>;
};

/** Filter operators for CalendarDate fields */
export type CalendarDateFilter = {
  /** Between range (inclusive) */
  _between?: InputMaybe<Array<Scalars['CalendarDate']['input']>>;
  /** Equals */
  _eq?: InputMaybe<Scalars['CalendarDate']['input']>;
  /** Greater than (after) */
  _gt?: InputMaybe<Scalars['CalendarDate']['input']>;
  /** Greater than or equal (on or after) */
  _gte?: InputMaybe<Scalars['CalendarDate']['input']>;
  /** In array */
  _in?: InputMaybe<Array<Scalars['CalendarDate']['input']>>;
  /** Is null */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Less than (before) */
  _lt?: InputMaybe<Scalars['CalendarDate']['input']>;
  /** Less than or equal (on or before) */
  _lte?: InputMaybe<Scalars['CalendarDate']['input']>;
  /** Not equals */
  _neq?: InputMaybe<Scalars['CalendarDate']['input']>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars['CalendarDate']['input']>>;
};

/** Filter operators for DateTime fields */
export type DateTimeFilter = {
  /** Between range (inclusive) */
  _between?: InputMaybe<Array<Scalars['DateTime']['input']>>;
  /** Equals */
  _eq?: InputMaybe<Scalars['DateTime']['input']>;
  /** Greater than (after) */
  _gt?: InputMaybe<Scalars['DateTime']['input']>;
  /** Greater than or equal (on or after) */
  _gte?: InputMaybe<Scalars['DateTime']['input']>;
  /** In array */
  _in?: InputMaybe<Array<Scalars['DateTime']['input']>>;
  /** Is null */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Less than (before) */
  _lt?: InputMaybe<Scalars['DateTime']['input']>;
  /** Less than or equal (on or before) */
  _lte?: InputMaybe<Scalars['DateTime']['input']>;
  /** Not equals */
  _neq?: InputMaybe<Scalars['DateTime']['input']>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars['DateTime']['input']>>;
};

/** External media data (YouTube, Vimeo, etc). */
export type ExternalMediaData = {
  __typename?: 'ExternalMediaData';
  /** External ID (YouTube video ID, Vimeo ID, etc). */
  externalId: Scalars['String']['output'];
  /** Provider-specific metadata. */
  providerMeta: Maybe<Scalars['JSON']['output']>;
};

/** A file represents a stored media asset. */
export type File = Node & {
  __typename?: 'File';
  /** Alt text for accessibility. */
  altText: Maybe<Scalars['String']['output']>;
  /** The date and time when the file was created. */
  createdAt: Scalars['DateTime']['output'];
  /** The date and time when the file was deleted (soft delete). */
  deletedAt: Maybe<Scalars['DateTime']['output']>;
  /** Deletion error code, if any. */
  deletionErrorCode: Maybe<Scalars['String']['output']>;
  /** Current deletion state (ACTIVE, SOFT_DELETED, DELETING). */
  deletionState: Scalars['String']['output'];
  /** Image/video dimensions (null if not applicable). */
  dimensions: Maybe<MediaDimensions>;
  /** Duration in milliseconds (for video/audio). */
  durationMs: Maybe<Scalars['Int']['output']>;
  /** File extension. */
  ext: Maybe<Scalars['String']['output']>;
  /** External media data (for YouTube, Vimeo, etc). */
  externalData: Maybe<ExternalMediaData>;
  /** The date and time when the last deletion error occurred. */
  failedAt: Maybe<Scalars['DateTime']['output']>;
  /** The globally unique ID of the file. */
  id: Scalars['ID']['output'];
  /** Whether the file has been processed. */
  isProcessed: Scalars['Boolean']['output'];
  /** Last deletion error details. */
  lastDeletionError: Maybe<Scalars['String']['output']>;
  mediaType: MediaType;
  /** Additional metadata. */
  meta: Maybe<Scalars['JSON']['output']>;
  /** Media type of the file content, such as image/jpeg or application/pdf; null when unknown. */
  mimeType: Maybe<Scalars['String']['output']>;
  /** Canonical provider URL before CDN routing and transforms. */
  originUrl: Scalars['String']['output'];
  /** Original filename supplied during upload, when available. */
  originalName: Maybe<Scalars['String']['output']>;
  previewFile: Maybe<File>;
  processedAt: Maybe<Scalars['DateTime']['output']>;
  processingError: Maybe<Scalars['String']['output']>;
  processingStatus: MediaProcessingStatus;
  /** Storage or external-media provider responsible for this file, as identified by FileProvider. */
  provider: FileProvider;
  /** S3-specific data (only for S3 provider). */
  s3Data: Maybe<S3ObjectData>;
  /** Size in bytes (0 for external providers). */
  sizeBytes: Scalars['BigInt']['output'];
  /** Source URL (for files uploaded from URL). */
  sourceUrl: Maybe<Scalars['String']['output']>;
  sources: Array<MediaSource>;
  thumbhash: Maybe<Scalars['String']['output']>;
  /** The date and time when the file was last updated. */
  updatedAt: Scalars['DateTime']['output'];
  /**
   * URL for accessing the file, resolved using the applicable CDN configuration and requested image
   * transform and country.
   */
  url: Scalars['String']['output'];
  /** Usage summary for this file. */
  usage: FileUsageSummary;
};


/** A file represents a stored media asset. */
export type FileUrlArgs = {
  country?: InputMaybe<Scalars['String']['input']>;
  transform?: InputMaybe<ImageTransformInput>;
};

/** A connection to a list of File items. */
export type FileConnection = {
  __typename?: 'FileConnection';
  /** Edges in the returned page, each containing a resource and its pagination cursor. */
  edges: Array<FileEdge>;
  /**
   * Page boundaries and availability of adjacent pages. Use the returned cursors with the pagination
   * arguments.
   */
  pageInfo: PageInfo;
  /** The total number of files. */
  totalCount: Scalars['Int']['output'];
};

/**
 * Input for creating an external media file (YouTube, Vimeo, etc).
 * Project context is determined from x-project-name header.
 */
export type FileCreateExternalInput = {
  /** Alt text for accessibility. */
  altText?: InputMaybe<Scalars['String']['input']>;
  /** Duration in milliseconds. */
  durationMs?: InputMaybe<Scalars['Int']['input']>;
  /** External ID (YouTube video ID, Vimeo ID, etc). */
  externalId: Scalars['String']['input'];
  /** Image height in pixels. */
  height?: InputMaybe<Scalars['Int']['input']>;
  /** Title/name of the media. */
  originalName?: InputMaybe<Scalars['String']['input']>;
  /** Provider type. */
  provider: FileProvider;
  /** Provider-specific metadata. */
  providerMeta?: InputMaybe<Scalars['JSON']['input']>;
  /** Thumbnail URL. */
  thumbnailUrl?: InputMaybe<Scalars['String']['input']>;
  /** Public URL to access the media. */
  url: Scalars['String']['input'];
  /** Image width in pixels. */
  width?: InputMaybe<Scalars['Int']['input']>;
};

/** Choose a multipart upload or an external reference. An external reference is never downloaded. */
export type FileCreateInput = {
  external?: InputMaybe<FileCreateExternalInput>;
  upload?: InputMaybe<FileUploadInput>;
};

/** Result of creating a project file. */
export type FileCreatePayload = {
  __typename?: 'FileCreatePayload';
  /** The created file. */
  file: Maybe<File>;
  /**
   * Validation and business errors reported by the mutation. An empty list indicates that no such
   * errors were reported.
   */
  userErrors: Array<GenericUserError>;
};

/** Payload for file deletion. */
export type FileDeletePayload = {
  __typename?: 'FileDeletePayload';
  /** The ID of the deleted file. */
  deletedFileId: Maybe<Scalars['ID']['output']>;
  /** Active usage when references prevent the file from moving to trash. */
  usage: Maybe<FileUsageSummary>;
  /**
   * Validation and business errors reported by the mutation. An empty list indicates that no such
   * errors were reported.
   */
  userErrors: Array<GenericUserError>;
};

/** An edge in a File connection. */
export type FileEdge = {
  __typename?: 'FileEdge';
  /**
   * Opaque cursor identifying this position in the connection. Pass it as after or before to request
   * an adjacent page.
   */
  cursor: Scalars['String']['output'];
  /** The resource associated with this edge. */
  node: File;
};

export type FileFieldsUpdateInput = {
  /** Alt text for accessibility. */
  altText?: InputMaybe<Scalars['String']['input']>;
  mediaType?: InputMaybe<MediaType>;
  /** Additional metadata. */
  meta?: InputMaybe<Scalars['JSON']['input']>;
  /** Original name. */
  originalName?: InputMaybe<Scalars['String']['input']>;
  previewFileId?: InputMaybe<Scalars['ID']['input']>;
  processingError?: InputMaybe<Scalars['String']['input']>;
  processingStatus?: InputMaybe<MediaProcessingStatus>;
  thumbhash?: InputMaybe<Scalars['String']['input']>;
};

export enum FileLifecycleAction {
  ClearError = 'CLEAR_ERROR',
  Restore = 'RESTORE'
}

export type FileLifecycleOperationInput = {
  action: FileLifecycleAction;
};

export type FileOperationResult = {
  __typename?: 'FileOperationResult';
  applied: Scalars['Boolean']['output'];
  entityId: Maybe<Scalars['ID']['output']>;
  errors: Array<GenericUserError>;
  source: Maybe<MediaSource>;
  type: FileOperationType;
};

export enum FileOperationType {
  Fields = 'FIELDS',
  Lifecycle = 'LIFECYCLE',
  Source = 'SOURCE'
}

/** Ordering configuration for File */
export type FileOrderByInput = {
  /** Sort direction */
  direction: SortDirection;
  /** Field to order by */
  field: FileOrderField;
};

/** Fields available for sorting File */
export enum FileOrderField {
  /** Sort by createdAt */
  CreatedAt = 'createdAt',
  /** Sort by durationMs */
  DurationMs = 'durationMs',
  /** Sort by ext */
  Ext = 'ext',
  /** Sort by height */
  Height = 'height',
  /** Sort by id */
  Id = 'id',
  /** Sort by isProcessed */
  IsProcessed = 'isProcessed',
  /** Sort by mediaType */
  MediaType = 'mediaType',
  /** Sort by mimeType */
  MimeType = 'mimeType',
  /** Sort by originalName */
  OriginalName = 'originalName',
  /** Sort by processingStatus */
  ProcessingStatus = 'processingStatus',
  /** Sort by provider */
  Provider = 'provider',
  /** Sort by sizeBytes */
  SizeBytes = 'sizeBytes',
  /** Sort by updatedAt */
  UpdatedAt = 'updatedAt',
  /** Sort by width */
  Width = 'width'
}

/** Provider type for files. */
export enum FileProvider {
  /** Local file storage */
  Local = 'LOCAL',
  /** File stored in S3 */
  S3 = 'S3',
  /** External URL */
  Url = 'URL',
  /** Vimeo video */
  Vimeo = 'VIMEO',
  /** YouTube video */
  Youtube = 'YOUTUBE'
}

export enum FileStateScope {
  Active = 'ACTIVE',
  All = 'ALL',
  Deleted = 'DELETED'
}

/** Input for updating a file. */
export type FileUpdateInput = {
  fields?: InputMaybe<FileFieldsUpdateInput>;
  lifecycle?: InputMaybe<FileLifecycleOperationInput>;
  sources?: InputMaybe<Array<MediaSourceOperationInput>>;
};

/** Payload for file update. */
export type FileUpdatePayload = {
  __typename?: 'FileUpdatePayload';
  /** The updated file. */
  file: Maybe<File>;
  operationResults: Array<FileOperationResult>;
  /**
   * Validation and business errors reported by the mutation. An empty list indicates that no such
   * errors were reported.
   */
  userErrors: Array<GenericUserError>;
};

export type FileUploadFromUrlInput = {
  /** Request key for safe retries after a network failure. */
  requestKey: Scalars['String']['input'];
  /** From 1 to 20 HTTP(S) image URLs. */
  urls: Array<Scalars['String']['input']>;
};

export type FileUploadFromUrlItem = {
  __typename?: 'FileUploadFromUrlItem';
  file: Maybe<File>;
  position: Scalars['Int']['output'];
  sourceUrl: Scalars['String']['output'];
  status: FileUploadFromUrlItemStatus;
  userErrors: Array<GenericUserError>;
};

export enum FileUploadFromUrlItemStatus {
  Failed = 'FAILED',
  Processing = 'PROCESSING',
  Queued = 'QUEUED',
  Succeeded = 'SUCCEEDED'
}

export type FileUploadFromUrlJob = {
  __typename?: 'FileUploadFromUrlJob';
  completedCount: Scalars['Int']['output'];
  createdAt: Scalars['DateTime']['output'];
  failedCount: Scalars['Int']['output'];
  finishedAt: Maybe<Scalars['DateTime']['output']>;
  id: Scalars['ID']['output'];
  items: Array<FileUploadFromUrlItem>;
  status: FileUploadFromUrlJobStatus;
  succeededCount: Scalars['Int']['output'];
  totalCount: Scalars['Int']['output'];
};

export enum FileUploadFromUrlJobStatus {
  Completed = 'COMPLETED',
  Queued = 'QUEUED',
  Running = 'RUNNING'
}

export type FileUploadFromUrlPayload = {
  __typename?: 'FileUploadFromUrlPayload';
  job: Maybe<FileUploadFromUrlJob>;
  userErrors: Array<GenericUserError>;
};

/** Binary file upload input. */
export type FileUploadInput = {
  /** Optional accessible alternative text. */
  altText?: InputMaybe<Scalars['String']['input']>;
  /** The binary file to upload. */
  file: Scalars['Upload']['input'];
};

/** Binary file upload result. */
export type FileUploadPayload = {
  __typename?: 'FileUploadPayload';
  file: Maybe<File>;
  userErrors: Array<GenericUserError>;
};

export type FileUsageCount = {
  __typename?: 'FileUsageCount';
  /** Number of unique entities referencing the file. */
  count: Scalars['Int']['output'];
  /** Entity type (user, organization, project, etc). */
  entityType: Scalars['String']['output'];
};

/** Ordering configuration for FileUsage */
export type FileUsageOrderByInput = {
  /** Sort direction */
  direction: SortDirection;
  /** Field to order by */
  field: FileUsageOrderField;
};

/** Fields available for sorting FileUsage */
export enum FileUsageOrderField {
  /** Sort by count */
  Count = 'count'
}

export type FileUsageSummary = {
  __typename?: 'FileUsageSummary';
  /** Usage breakdown by entity type. */
  byEntity: Array<FileUsageCount>;
  /** Whether the file is active (not soft-deleted). */
  fileActive: Scalars['Boolean']['output'];
  /** Total number of unique entities referencing the file. */
  totalCount: Scalars['Int']['output'];
};

/** Filter conditions for FileUsage */
export type FileUsageWhereInput = {
  /** Logical AND of multiple conditions */
  _and?: InputMaybe<Array<FileUsageWhereInput>>;
  /** Negate the condition */
  _not?: InputMaybe<FileUsageWhereInput>;
  /** Logical OR of multiple conditions */
  _or?: InputMaybe<Array<FileUsageWhereInput>>;
  /** Filter by count */
  count?: InputMaybe<IntFilter>;
};

/** Filter conditions for File */
export type FileWhereInput = {
  /** Logical AND of multiple conditions */
  _and?: InputMaybe<Array<FileWhereInput>>;
  /** Negate the condition */
  _not?: InputMaybe<FileWhereInput>;
  /** Logical OR of multiple conditions */
  _or?: InputMaybe<Array<FileWhereInput>>;
  /** Filter by createdAt */
  createdAt?: InputMaybe<DateTimeFilter>;
  /** Filter by durationMs */
  durationMs?: InputMaybe<IntFilter>;
  /** Filter by ext */
  ext?: InputMaybe<StringFilter>;
  /** Filter by height */
  height?: InputMaybe<IntFilter>;
  /** Filter by id */
  id?: InputMaybe<IdFilter>;
  /** Filter by isProcessed */
  isProcessed?: InputMaybe<BooleanFilter>;
  /** Filter by mediaType */
  mediaType?: InputMaybe<StringFilter>;
  /** Filter by mimeType */
  mimeType?: InputMaybe<StringFilter>;
  /** Filter by originalName */
  originalName?: InputMaybe<StringFilter>;
  /** Filter by processingStatus */
  processingStatus?: InputMaybe<StringFilter>;
  /** Filter by provider */
  provider?: InputMaybe<StringFilter>;
  /** Filter by sizeBytes */
  sizeBytes?: InputMaybe<IntFilter>;
  /** Filter by updatedAt */
  updatedAt?: InputMaybe<DateTimeFilter>;
  /** Filter by related usage */
  usage?: InputMaybe<FileUsageWhereInput>;
  /** Filter by width */
  width?: InputMaybe<IntFilter>;
};

/** Filter operators for Float fields */
export type FloatFilter = {
  /** Between range (inclusive) */
  _between?: InputMaybe<Array<Scalars['Float']['input']>>;
  /** Equals */
  _eq?: InputMaybe<Scalars['Float']['input']>;
  /** Greater than */
  _gt?: InputMaybe<Scalars['Float']['input']>;
  /** Greater than or equal */
  _gte?: InputMaybe<Scalars['Float']['input']>;
  /** In array */
  _in?: InputMaybe<Array<Scalars['Float']['input']>>;
  /** Is null */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Less than */
  _lt?: InputMaybe<Scalars['Float']['input']>;
  /** Less than or equal */
  _lte?: InputMaybe<Scalars['Float']['input']>;
  /** Not equals */
  _neq?: InputMaybe<Scalars['Float']['input']>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars['Float']['input']>>;
};

/** A generic user error type for mutation responses. */
export type GenericUserError = UserError & {
  __typename?: 'GenericUserError';
  code: Maybe<Scalars['String']['output']>;
  field: Maybe<Array<Scalars['String']['output']>>;
  message: Scalars['String']['output'];
};

/** Filter operators for ID fields */
export type IdFilter = {
  /** Equals */
  _eq?: InputMaybe<Scalars['ID']['input']>;
  /** In array */
  _in?: InputMaybe<Array<Scalars['ID']['input']>>;
  /** Is null */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Not equals */
  _neq?: InputMaybe<Scalars['ID']['input']>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars['ID']['input']>>;
};

export enum ImageContentType {
  Avif = 'AVIF',
  Jpg = 'JPG',
  Png = 'PNG',
  Webp = 'WEBP'
}

/** How the image is resized to fit the requested box. */
export enum ImageFitMode {
  Contain = 'CONTAIN',
  Cover = 'COVER',
  Fill = 'FILL',
  Inside = 'INSIDE',
  Outside = 'OUTSIDE'
}

/** Anchor used when the selected fit mode crops or pads the image. */
export enum ImageGravity {
  Auto = 'AUTO',
  Bottom = 'BOTTOM',
  BottomLeft = 'BOTTOM_LEFT',
  BottomRight = 'BOTTOM_RIGHT',
  Center = 'CENTER',
  Left = 'LEFT',
  Right = 'RIGHT',
  Top = 'TOP',
  TopLeft = 'TOP_LEFT',
  TopRight = 'TOP_RIGHT'
}

export type ImageTransformInput = {
  fit?: InputMaybe<ImageFitMode>;
  gravity?: InputMaybe<ImageGravity>;
  maxHeight?: InputMaybe<Scalars['Int']['input']>;
  maxWidth?: InputMaybe<Scalars['Int']['input']>;
  preferredContentType?: InputMaybe<ImageContentType>;
  /** Output quality, 1-100. Bounded by the selected CdnConfiguration's minQuality/maxQuality when configured. */
  quality?: InputMaybe<Scalars['Int']['input']>;
  scale?: InputMaybe<Scalars['Int']['input']>;
};

/** Filter operators for Int fields */
export type IntFilter = {
  /** Between range (inclusive) */
  _between?: InputMaybe<Array<Scalars['Int']['input']>>;
  /** Equals */
  _eq?: InputMaybe<Scalars['Int']['input']>;
  /** Greater than */
  _gt?: InputMaybe<Scalars['Int']['input']>;
  /** Greater than or equal */
  _gte?: InputMaybe<Scalars['Int']['input']>;
  /** In array */
  _in?: InputMaybe<Array<Scalars['Int']['input']>>;
  /** Is null */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Less than */
  _lt?: InputMaybe<Scalars['Int']['input']>;
  /** Less than or equal */
  _lte?: InputMaybe<Scalars['Int']['input']>;
  /** Not equals */
  _neq?: InputMaybe<Scalars['Int']['input']>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars['Int']['input']>>;
};

/** Filter operators for LocalDateTime fields */
export type LocalDateTimeFilter = {
  /** Between range (inclusive) */
  _between?: InputMaybe<Array<Scalars['LocalDateTime']['input']>>;
  /** Equals */
  _eq?: InputMaybe<Scalars['LocalDateTime']['input']>;
  /** Greater than (after) */
  _gt?: InputMaybe<Scalars['LocalDateTime']['input']>;
  /** Greater than or equal (on or after) */
  _gte?: InputMaybe<Scalars['LocalDateTime']['input']>;
  /** In array */
  _in?: InputMaybe<Array<Scalars['LocalDateTime']['input']>>;
  /** Is null */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Less than (before) */
  _lt?: InputMaybe<Scalars['LocalDateTime']['input']>;
  /** Less than or equal (on or before) */
  _lte?: InputMaybe<Scalars['LocalDateTime']['input']>;
  /** Not equals */
  _neq?: InputMaybe<Scalars['LocalDateTime']['input']>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars['LocalDateTime']['input']>>;
};

export { LocaleCode };

/** Image/video dimensions. */
export type MediaDimensions = {
  __typename?: 'MediaDimensions';
  /** Height in pixels. */
  height: Scalars['Int']['output'];
  /** Width in pixels. */
  width: Scalars['Int']['output'];
};

export enum MediaProcessingStatus {
  Failed = 'FAILED',
  Pending = 'PENDING',
  Processing = 'PROCESSING',
  Ready = 'READY'
}

export type MediaSource = {
  __typename?: 'MediaSource';
  createdAt: Scalars['DateTime']['output'];
  format: Scalars['String']['output'];
  kind: Scalars['String']['output'];
  sortOrder: Scalars['Int']['output'];
  sourceFile: File;
};

export enum MediaSourceOperationAction {
  Create = 'CREATE',
  Delete = 'DELETE',
  Update = 'UPDATE'
}

export type MediaSourceOperationInput = {
  action: MediaSourceOperationAction;
  sourceFileId: Scalars['ID']['input'];
  values?: InputMaybe<MediaSourceValuesInput>;
};

export type MediaSourceValuesInput = {
  format?: InputMaybe<Scalars['String']['input']>;
  kind?: InputMaybe<Scalars['String']['input']>;
  sortOrder?: InputMaybe<Scalars['Int']['input']>;
};

export enum MediaType {
  ExternalVideo = 'EXTERNAL_VIDEO',
  GenericFile = 'GENERIC_FILE',
  Image = 'IMAGE',
  Model_3D = 'MODEL_3D',
  Video = 'VIDEO'
}

export type Mutation = {
  __typename?: 'Mutation';
  fileCreate: FileCreatePayload;
  fileDelete: FileDeletePayload;
  fileUpdate: FileUpdatePayload;
  fileUploadFromUrl: FileUploadFromUrlPayload;
  /** Uploads an image that the selected organization can use as its logo. Requires org.profile:write. */
  organizationLogoUpload: FileUploadPayload;
  profileAvatarUpload: FileUploadPayload;
};


export type MutationFileCreateArgs = {
  input: FileCreateInput;
};


export type MutationFileDeleteArgs = {
  fileId: Scalars['ID']['input'];
  permanent?: Scalars['Boolean']['input'];
};


export type MutationFileUpdateArgs = {
  fileId: Scalars['ID']['input'];
  operations: FileUpdateInput;
};


export type MutationFileUploadFromUrlArgs = {
  input: FileUploadFromUrlInput;
};


export type MutationOrganizationLogoUploadArgs = {
  input: FileUploadInput;
};


export type MutationProfileAvatarUploadArgs = {
  input: FileUploadInput;
};

/**
 * An object addressable by a Relay global ID.
 *
 * Consumers must treat the encoded ID as opaque.
 */
export type Node = {
  /** Relay global ID of the object. */
  id: Scalars['ID']['output'];
};

/** Relay pagination metadata shared with existing Admin subgraphs. */
export type PageInfo = {
  __typename?: 'PageInfo';
  /** Opaque cursor of the last edge, or null for an empty page. */
  endCursor: Maybe<Scalars['String']['output']>;
  /** Whether another page exists after endCursor. */
  hasNextPage: Scalars['Boolean']['output'];
  /** Whether another page exists before startCursor. */
  hasPreviousPage: Scalars['Boolean']['output'];
  /** Opaque cursor of the first edge, or null for an empty page. */
  startCursor: Maybe<Scalars['String']['output']>;
};

export type Query = {
  __typename?: 'Query';
  /** Returns a file by ID. */
  file: Maybe<File>;
  fileUploadFromUrlJob: Maybe<FileUploadFromUrlJob>;
  /**
   * Returns files owned by the selected project, with filtering, sorting, and cursor pagination. The
   * state argument controls whether active files, deleted files, or both are included. A project without
   * a media asset group returns an empty connection.
   */
  files: FileConnection;
};


export type QueryFileArgs = {
  id: Scalars['ID']['input'];
};


export type QueryFileUploadFromUrlJobArgs = {
  id: Scalars['ID']['input'];
};


export type QueryFilesArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  orderBy?: InputMaybe<Array<FileOrderByInput>>;
  state?: InputMaybe<FileStateScope>;
  where?: InputMaybe<FileWhereInput>;
};

/** S3-specific file data. */
export type S3ObjectData = {
  __typename?: 'S3ObjectData';
  /** The bucket ID where this file is stored. */
  bucketId: Scalars['ID']['output'];
  /** ETag from S3. */
  etag: Maybe<Scalars['String']['output']>;
  /** S3 object key (path within bucket). */
  objectKey: Scalars['String']['output'];
  /** Storage class (STANDARD, GLACIER, etc). */
  storageClass: Scalars['String']['output'];
};

/** Sort direction */
export enum SortDirection {
  Asc = 'asc',
  Desc = 'desc'
}

/** Filter operators for String fields */
export type StringFilter = {
  /** Contains substring (case-sensitive) */
  _contains?: InputMaybe<Scalars['String']['input']>;
  /** Contains substring (case-insensitive) */
  _containsi?: InputMaybe<Scalars['String']['input']>;
  /** Ends with (case-sensitive) */
  _endsWith?: InputMaybe<Scalars['String']['input']>;
  /** Ends with (case-insensitive) */
  _endsWithi?: InputMaybe<Scalars['String']['input']>;
  /** Equals */
  _eq?: InputMaybe<Scalars['String']['input']>;
  /** In array */
  _in?: InputMaybe<Array<Scalars['String']['input']>>;
  /** Is null */
  _is?: InputMaybe<Scalars['Boolean']['input']>;
  /** Is not null */
  _isNot?: InputMaybe<Scalars['Boolean']['input']>;
  /** Not equals */
  _neq?: InputMaybe<Scalars['String']['input']>;
  /** Does not contain substring (case-sensitive) */
  _notContains?: InputMaybe<Scalars['String']['input']>;
  /** Does not contain substring (case-insensitive) */
  _notContainsi?: InputMaybe<Scalars['String']['input']>;
  /** Not in array */
  _notIn?: InputMaybe<Array<Scalars['String']['input']>>;
  /** Starts with (case-sensitive) */
  _startsWith?: InputMaybe<Scalars['String']['input']>;
  /** Starts with (case-insensitive) */
  _startsWithi?: InputMaybe<Scalars['String']['input']>;
};

/** Expected mutation error displayable to an authorized Admin user. */
export type UserError = {
  /** Stable machine-readable error code, or null when no narrower code applies. */
  code: Maybe<Scalars['String']['output']>;
  /** Path to the invalid input field, or null for an aggregate-level error. */
  field: Maybe<Array<Scalars['String']['output']>>;
  /** Human-readable error explanation. */
  message: Scalars['String']['output'];
};

export type WithIndex<TObject> = TObject & Record<string, any>;
export type ResolversObject<TObject> = WithIndex<TObject>;

export type ResolverTypeWrapper<T> = Promise<T> | T;

export type ReferenceResolver<TResult, TReference, TContext> = (
      reference: TReference,
      context: TContext,
      info: GraphQLResolveInfo
    ) => Promise<TResult> | TResult;

      type ScalarCheck<T, S> = S extends true ? T : NullableCheck<T, S>;
      type NullableCheck<T, S> = Maybe<T> extends T ? Maybe<ListCheck<NonNullable<T>, S>> : ListCheck<T, S>;
      type ListCheck<T, S> = T extends (infer U)[] ? NullableCheck<U, S>[] : GraphQLRecursivePick<T, S>;
      export type GraphQLRecursivePick<T, S> = { [K in keyof T & keyof S]: ScalarCheck<T[K], S[K]> };
    

export type ResolverWithResolve<TResult, TParent, TContext, TArgs> = {
  resolve: ResolverFn<TResult, TParent, TContext, TArgs>;
};
export type Resolver<TResult, TParent = {}, TContext = {}, TArgs = {}> = ResolverFn<TResult, TParent, TContext, TArgs> | ResolverWithResolve<TResult, TParent, TContext, TArgs>;

export type ResolverFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => Promise<TResult> | TResult;

export type SubscriptionSubscribeFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => AsyncIterable<TResult> | Promise<AsyncIterable<TResult>>;

export type SubscriptionResolveFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => TResult | Promise<TResult>;

export interface SubscriptionSubscriberObject<TResult, TKey extends string, TParent, TContext, TArgs> {
  subscribe: SubscriptionSubscribeFn<{ [key in TKey]: TResult }, TParent, TContext, TArgs>;
  resolve?: SubscriptionResolveFn<TResult, { [key in TKey]: TResult }, TContext, TArgs>;
}

export interface SubscriptionResolverObject<TResult, TParent, TContext, TArgs> {
  subscribe: SubscriptionSubscribeFn<any, TParent, TContext, TArgs>;
  resolve: SubscriptionResolveFn<TResult, any, TContext, TArgs>;
}

export type SubscriptionObject<TResult, TKey extends string, TParent, TContext, TArgs> =
  | SubscriptionSubscriberObject<TResult, TKey, TParent, TContext, TArgs>
  | SubscriptionResolverObject<TResult, TParent, TContext, TArgs>;

export type SubscriptionResolver<TResult, TKey extends string, TParent = {}, TContext = {}, TArgs = {}> =
  | ((...args: any[]) => SubscriptionObject<TResult, TKey, TParent, TContext, TArgs>)
  | SubscriptionObject<TResult, TKey, TParent, TContext, TArgs>;

export type TypeResolveFn<TTypes, TParent = {}, TContext = {}> = (
  parent: TParent,
  context: TContext,
  info: GraphQLResolveInfo
) => Maybe<TTypes> | Promise<Maybe<TTypes>>;

export type IsTypeOfResolverFn<T = {}, TContext = {}> = (obj: T, context: TContext, info: GraphQLResolveInfo) => boolean | Promise<boolean>;

export type NextResolverFn<T> = () => Promise<T>;

export type DirectiveResolverFn<TResult = {}, TParent = {}, TContext = {}, TArgs = {}> = (
  next: NextResolverFn<TResult>,
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo
) => TResult | Promise<TResult>;


/** Mapping of interface types */
export type ResolversInterfaceTypes<_RefType extends Record<string, unknown>> = ResolversObject<{
  Node: ( File );
  UserError: ( GenericUserError );
}>;

/** Mapping between all available schema types and the resolvers types */
export type ResolversTypes = ResolversObject<{
  BigInt: ResolverTypeWrapper<Scalars['BigInt']['output']>;
  BooleanFilter: BooleanFilter;
  Boolean: ResolverTypeWrapper<Scalars['Boolean']['output']>;
  CalendarDate: ResolverTypeWrapper<Scalars['CalendarDate']['output']>;
  CalendarDateFilter: CalendarDateFilter;
  DateTime: ResolverTypeWrapper<Scalars['DateTime']['output']>;
  DateTimeFilter: DateTimeFilter;
  Decimal: ResolverTypeWrapper<Scalars['Decimal']['output']>;
  Email: ResolverTypeWrapper<Scalars['Email']['output']>;
  ExternalMediaData: ResolverTypeWrapper<ExternalMediaData>;
  String: ResolverTypeWrapper<Scalars['String']['output']>;
  File: ResolverTypeWrapper<File>;
  Int: ResolverTypeWrapper<Scalars['Int']['output']>;
  ID: ResolverTypeWrapper<Scalars['ID']['output']>;
  FileConnection: ResolverTypeWrapper<FileConnection>;
  FileCreateExternalInput: FileCreateExternalInput;
  FileCreateInput: FileCreateInput;
  FileCreatePayload: ResolverTypeWrapper<FileCreatePayload>;
  FileDeletePayload: ResolverTypeWrapper<FileDeletePayload>;
  FileEdge: ResolverTypeWrapper<FileEdge>;
  FileFieldsUpdateInput: FileFieldsUpdateInput;
  FileLifecycleAction: FileLifecycleAction;
  FileLifecycleOperationInput: FileLifecycleOperationInput;
  FileOperationResult: ResolverTypeWrapper<FileOperationResult>;
  FileOperationType: FileOperationType;
  FileOrderByInput: FileOrderByInput;
  FileOrderField: FileOrderField;
  FileProvider: FileProvider;
  FileStateScope: FileStateScope;
  FileUpdateInput: FileUpdateInput;
  FileUpdatePayload: ResolverTypeWrapper<FileUpdatePayload>;
  FileUploadFromUrlInput: FileUploadFromUrlInput;
  FileUploadFromUrlItem: ResolverTypeWrapper<FileUploadFromUrlItem>;
  FileUploadFromUrlItemStatus: FileUploadFromUrlItemStatus;
  FileUploadFromUrlJob: ResolverTypeWrapper<FileUploadFromUrlJob>;
  FileUploadFromUrlJobStatus: FileUploadFromUrlJobStatus;
  FileUploadFromUrlPayload: ResolverTypeWrapper<FileUploadFromUrlPayload>;
  FileUploadInput: FileUploadInput;
  FileUploadPayload: ResolverTypeWrapper<FileUploadPayload>;
  FileUsageCount: ResolverTypeWrapper<FileUsageCount>;
  FileUsageOrderByInput: FileUsageOrderByInput;
  FileUsageOrderField: FileUsageOrderField;
  FileUsageSummary: ResolverTypeWrapper<FileUsageSummary>;
  FileUsageWhereInput: FileUsageWhereInput;
  FileWhereInput: FileWhereInput;
  FloatFilter: FloatFilter;
  Float: ResolverTypeWrapper<Scalars['Float']['output']>;
  GenericUserError: ResolverTypeWrapper<GenericUserError>;
  IDFilter: IdFilter;
  ImageContentType: ImageContentType;
  ImageFitMode: ImageFitMode;
  ImageGravity: ImageGravity;
  ImageTransformInput: ImageTransformInput;
  IntFilter: IntFilter;
  JSON: ResolverTypeWrapper<Scalars['JSON']['output']>;
  LocalDateTime: ResolverTypeWrapper<Scalars['LocalDateTime']['output']>;
  LocalDateTimeFilter: LocalDateTimeFilter;
  LocaleCode: LocaleCode;
  MediaDimensions: ResolverTypeWrapper<MediaDimensions>;
  MediaProcessingStatus: MediaProcessingStatus;
  MediaSource: ResolverTypeWrapper<MediaSource>;
  MediaSourceOperationAction: MediaSourceOperationAction;
  MediaSourceOperationInput: MediaSourceOperationInput;
  MediaSourceValuesInput: MediaSourceValuesInput;
  MediaType: MediaType;
  Mutation: ResolverTypeWrapper<{}>;
  Node: ResolverTypeWrapper<ResolversInterfaceTypes<ResolversTypes>['Node']>;
  PageInfo: ResolverTypeWrapper<PageInfo>;
  Query: ResolverTypeWrapper<{}>;
  S3ObjectData: ResolverTypeWrapper<S3ObjectData>;
  SortDirection: SortDirection;
  StringFilter: StringFilter;
  URL: ResolverTypeWrapper<Scalars['URL']['output']>;
  Upload: ResolverTypeWrapper<Scalars['Upload']['output']>;
  UserError: ResolverTypeWrapper<ResolversInterfaceTypes<ResolversTypes>['UserError']>;
}>;

/** Mapping between all available schema types and the resolvers parents */
export type ResolversParentTypes = ResolversObject<{
  BigInt: Scalars['BigInt']['output'];
  BooleanFilter: BooleanFilter;
  Boolean: Scalars['Boolean']['output'];
  CalendarDate: Scalars['CalendarDate']['output'];
  CalendarDateFilter: CalendarDateFilter;
  DateTime: Scalars['DateTime']['output'];
  DateTimeFilter: DateTimeFilter;
  Decimal: Scalars['Decimal']['output'];
  Email: Scalars['Email']['output'];
  ExternalMediaData: ExternalMediaData;
  String: Scalars['String']['output'];
  File: File;
  Int: Scalars['Int']['output'];
  ID: Scalars['ID']['output'];
  FileConnection: FileConnection;
  FileCreateExternalInput: FileCreateExternalInput;
  FileCreateInput: FileCreateInput;
  FileCreatePayload: FileCreatePayload;
  FileDeletePayload: FileDeletePayload;
  FileEdge: FileEdge;
  FileFieldsUpdateInput: FileFieldsUpdateInput;
  FileLifecycleOperationInput: FileLifecycleOperationInput;
  FileOperationResult: FileOperationResult;
  FileOrderByInput: FileOrderByInput;
  FileUpdateInput: FileUpdateInput;
  FileUpdatePayload: FileUpdatePayload;
  FileUploadFromUrlInput: FileUploadFromUrlInput;
  FileUploadFromUrlItem: FileUploadFromUrlItem;
  FileUploadFromUrlJob: FileUploadFromUrlJob;
  FileUploadFromUrlPayload: FileUploadFromUrlPayload;
  FileUploadInput: FileUploadInput;
  FileUploadPayload: FileUploadPayload;
  FileUsageCount: FileUsageCount;
  FileUsageOrderByInput: FileUsageOrderByInput;
  FileUsageSummary: FileUsageSummary;
  FileUsageWhereInput: FileUsageWhereInput;
  FileWhereInput: FileWhereInput;
  FloatFilter: FloatFilter;
  Float: Scalars['Float']['output'];
  GenericUserError: GenericUserError;
  IDFilter: IdFilter;
  ImageTransformInput: ImageTransformInput;
  IntFilter: IntFilter;
  JSON: Scalars['JSON']['output'];
  LocalDateTime: Scalars['LocalDateTime']['output'];
  LocalDateTimeFilter: LocalDateTimeFilter;
  MediaDimensions: MediaDimensions;
  MediaSource: MediaSource;
  MediaSourceOperationInput: MediaSourceOperationInput;
  MediaSourceValuesInput: MediaSourceValuesInput;
  Mutation: {};
  Node: ResolversInterfaceTypes<ResolversParentTypes>['Node'];
  PageInfo: PageInfo;
  Query: {};
  S3ObjectData: S3ObjectData;
  StringFilter: StringFilter;
  URL: Scalars['URL']['output'];
  Upload: Scalars['Upload']['output'];
  UserError: ResolversInterfaceTypes<ResolversParentTypes>['UserError'];
}>;

export interface BigIntScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['BigInt'], any> {
  name: 'BigInt';
}

export interface CalendarDateScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['CalendarDate'], any> {
  name: 'CalendarDate';
}

export interface DateTimeScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['DateTime'], any> {
  name: 'DateTime';
}

export interface DecimalScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['Decimal'], any> {
  name: 'Decimal';
}

export interface EmailScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['Email'], any> {
  name: 'Email';
}

export type ExternalMediaDataResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ExternalMediaData'] = ResolversParentTypes['ExternalMediaData']> = ResolversObject<{
  externalId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  providerMeta?: Resolver<Maybe<ResolversTypes['JSON']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type FileResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['File'] = ResolversParentTypes['File']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['File']>, { __typename: 'File' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  altText?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  deletedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  deletionErrorCode?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  deletionState?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  dimensions?: Resolver<Maybe<ResolversTypes['MediaDimensions']>, ParentType, ContextType>;
  durationMs?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  ext?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  externalData?: Resolver<Maybe<ResolversTypes['ExternalMediaData']>, ParentType, ContextType>;
  failedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  isProcessed?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  lastDeletionError?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  mediaType?: Resolver<ResolversTypes['MediaType'], ParentType, ContextType>;
  meta?: Resolver<Maybe<ResolversTypes['JSON']>, ParentType, ContextType>;
  mimeType?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  originUrl?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  originalName?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  previewFile?: Resolver<Maybe<ResolversTypes['File']>, ParentType, ContextType>;
  processedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  processingError?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  processingStatus?: Resolver<ResolversTypes['MediaProcessingStatus'], ParentType, ContextType>;
  provider?: Resolver<ResolversTypes['FileProvider'], ParentType, ContextType>;
  s3Data?: Resolver<Maybe<ResolversTypes['S3ObjectData']>, ParentType, ContextType>;
  sizeBytes?: Resolver<ResolversTypes['BigInt'], ParentType, ContextType>;
  sourceUrl?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  sources?: Resolver<Array<ResolversTypes['MediaSource']>, ParentType, ContextType>;
  thumbhash?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  updatedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  url?: Resolver<ResolversTypes['String'], ParentType, ContextType, Partial<FileUrlArgs>>;
  usage?: Resolver<ResolversTypes['FileUsageSummary'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type FileConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['FileConnection'] = ResolversParentTypes['FileConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['FileEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type FileCreatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['FileCreatePayload'] = ResolversParentTypes['FileCreatePayload']> = ResolversObject<{
  file?: Resolver<Maybe<ResolversTypes['File']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type FileDeletePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['FileDeletePayload'] = ResolversParentTypes['FileDeletePayload']> = ResolversObject<{
  deletedFileId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  usage?: Resolver<Maybe<ResolversTypes['FileUsageSummary']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type FileEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['FileEdge'] = ResolversParentTypes['FileEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['File'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type FileOperationResultResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['FileOperationResult'] = ResolversParentTypes['FileOperationResult']> = ResolversObject<{
  applied?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  entityId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  errors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  source?: Resolver<Maybe<ResolversTypes['MediaSource']>, ParentType, ContextType>;
  type?: Resolver<ResolversTypes['FileOperationType'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type FileUpdatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['FileUpdatePayload'] = ResolversParentTypes['FileUpdatePayload']> = ResolversObject<{
  file?: Resolver<Maybe<ResolversTypes['File']>, ParentType, ContextType>;
  operationResults?: Resolver<Array<ResolversTypes['FileOperationResult']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type FileUploadFromUrlItemResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['FileUploadFromUrlItem'] = ResolversParentTypes['FileUploadFromUrlItem']> = ResolversObject<{
  file?: Resolver<Maybe<ResolversTypes['File']>, ParentType, ContextType>;
  position?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  sourceUrl?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  status?: Resolver<ResolversTypes['FileUploadFromUrlItemStatus'], ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type FileUploadFromUrlJobResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['FileUploadFromUrlJob'] = ResolversParentTypes['FileUploadFromUrlJob']> = ResolversObject<{
  completedCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  failedCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  finishedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  items?: Resolver<Array<ResolversTypes['FileUploadFromUrlItem']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['FileUploadFromUrlJobStatus'], ParentType, ContextType>;
  succeededCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type FileUploadFromUrlPayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['FileUploadFromUrlPayload'] = ResolversParentTypes['FileUploadFromUrlPayload']> = ResolversObject<{
  job?: Resolver<Maybe<ResolversTypes['FileUploadFromUrlJob']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type FileUploadPayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['FileUploadPayload'] = ResolversParentTypes['FileUploadPayload']> = ResolversObject<{
  file?: Resolver<Maybe<ResolversTypes['File']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type FileUsageCountResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['FileUsageCount'] = ResolversParentTypes['FileUsageCount']> = ResolversObject<{
  count?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  entityType?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type FileUsageSummaryResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['FileUsageSummary'] = ResolversParentTypes['FileUsageSummary']> = ResolversObject<{
  byEntity?: Resolver<Array<ResolversTypes['FileUsageCount']>, ParentType, ContextType>;
  fileActive?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type GenericUserErrorResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['GenericUserError'] = ResolversParentTypes['GenericUserError']> = ResolversObject<{
  code?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  field?: Resolver<Maybe<Array<ResolversTypes['String']>>, ParentType, ContextType>;
  message?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export interface JsonScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['JSON'], any> {
  name: 'JSON';
}

export interface LocalDateTimeScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['LocalDateTime'], any> {
  name: 'LocalDateTime';
}

export type LocaleCodeResolvers = EnumResolverSignature<{ ak?: any, am?: any, ar?: any, as?: any, az?: any, be?: any, bg?: any, bm?: any, bn?: any, bo?: any, br?: any, bs?: any, ca?: any, ce?: any, ckb?: any, cs?: any, cy?: any, da?: any, de?: any, dz?: any, ee?: any, el?: any, en?: any, eo?: any, es?: any, et?: any, eu?: any, fa?: any, ff?: any, fi?: any, fil?: any, fo?: any, fr?: any, fy?: any, ga?: any, gd?: any, gl?: any, gu?: any, gv?: any, ha?: any, he?: any, hi?: any, hr?: any, hu?: any, hy?: any, ia?: any, id?: any, ig?: any, ii?: any, is?: any, it?: any, ja?: any, jv?: any, ka?: any, ki?: any, kk?: any, kl?: any, km?: any, kn?: any, ko?: any, ks?: any, ku?: any, kw?: any, ky?: any, lb?: any, lg?: any, ln?: any, lo?: any, lt?: any, lu?: any, lv?: any, mg?: any, mi?: any, mk?: any, ml?: any, mn?: any, mr?: any, ms?: any, mt?: any, my?: any, nb?: any, nd?: any, ne?: any, nl?: any, nn?: any, no?: any, om?: any, or?: any, os?: any, pa?: any, pl?: any, ps?: any, pt_BR?: any, pt_PT?: any, qu?: any, rm?: any, rn?: any, ro?: any, ru?: any, rw?: any, sa?: any, sc?: any, sd?: any, se?: any, sg?: any, si?: any, sk?: any, sl?: any, sn?: any, so?: any, sq?: any, sr?: any, su?: any, sv?: any, sw?: any, ta?: any, te?: any, tg?: any, th?: any, ti?: any, tk?: any, to?: any, tr?: any, tt?: any, ug?: any, uk?: any, ur?: any, uz?: any, vi?: any, wo?: any, xh?: any, yi?: any, yo?: any, zh_CN?: any, zh_TW?: any, zu?: any }, ResolversTypes['LocaleCode']>;

export type MediaDimensionsResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['MediaDimensions'] = ResolversParentTypes['MediaDimensions']> = ResolversObject<{
  height?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  width?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type MediaSourceResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['MediaSource'] = ResolversParentTypes['MediaSource']> = ResolversObject<{
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  format?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  kind?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  sortOrder?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  sourceFile?: Resolver<ResolversTypes['File'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type MutationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Mutation'] = ResolversParentTypes['Mutation']> = ResolversObject<{
  fileCreate?: Resolver<ResolversTypes['FileCreatePayload'], ParentType, ContextType, RequireFields<MutationFileCreateArgs, 'input'>>;
  fileDelete?: Resolver<ResolversTypes['FileDeletePayload'], ParentType, ContextType, RequireFields<MutationFileDeleteArgs, 'fileId' | 'permanent'>>;
  fileUpdate?: Resolver<ResolversTypes['FileUpdatePayload'], ParentType, ContextType, RequireFields<MutationFileUpdateArgs, 'fileId' | 'operations'>>;
  fileUploadFromUrl?: Resolver<ResolversTypes['FileUploadFromUrlPayload'], ParentType, ContextType, RequireFields<MutationFileUploadFromUrlArgs, 'input'>>;
  organizationLogoUpload?: Resolver<ResolversTypes['FileUploadPayload'], ParentType, ContextType, RequireFields<MutationOrganizationLogoUploadArgs, 'input'>>;
  profileAvatarUpload?: Resolver<ResolversTypes['FileUploadPayload'], ParentType, ContextType, RequireFields<MutationProfileAvatarUploadArgs, 'input'>>;
}>;

export type NodeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Node'] = ResolversParentTypes['Node']> = ResolversObject<{
  __resolveType: TypeResolveFn<'File', ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
}>;

export type PageInfoResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['PageInfo'] = ResolversParentTypes['PageInfo']> = ResolversObject<{
  endCursor?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  hasNextPage?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  hasPreviousPage?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  startCursor?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type QueryResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Query'] = ResolversParentTypes['Query']> = ResolversObject<{
  file?: Resolver<Maybe<ResolversTypes['File']>, ParentType, ContextType, RequireFields<QueryFileArgs, 'id'>>;
  fileUploadFromUrlJob?: Resolver<Maybe<ResolversTypes['FileUploadFromUrlJob']>, ParentType, ContextType, RequireFields<QueryFileUploadFromUrlJobArgs, 'id'>>;
  files?: Resolver<ResolversTypes['FileConnection'], ParentType, ContextType, RequireFields<QueryFilesArgs, 'state'>>;
}>;

export type S3ObjectDataResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['S3ObjectData'] = ResolversParentTypes['S3ObjectData']> = ResolversObject<{
  bucketId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  etag?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  objectKey?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  storageClass?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export interface UrlScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['URL'], any> {
  name: 'URL';
}

export interface UploadScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['Upload'], any> {
  name: 'Upload';
}

export type UserErrorResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['UserError'] = ResolversParentTypes['UserError']> = ResolversObject<{
  __resolveType: TypeResolveFn<'GenericUserError', ParentType, ContextType>;
  code?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  field?: Resolver<Maybe<Array<ResolversTypes['String']>>, ParentType, ContextType>;
  message?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
}>;

export type Resolvers<ContextType = ServiceContext> = ResolversObject<{
  BigInt?: GraphQLScalarType;
  CalendarDate?: GraphQLScalarType;
  DateTime?: GraphQLScalarType;
  Decimal?: GraphQLScalarType;
  Email?: GraphQLScalarType;
  ExternalMediaData?: ExternalMediaDataResolvers<ContextType>;
  File?: FileResolvers<ContextType>;
  FileConnection?: FileConnectionResolvers<ContextType>;
  FileCreatePayload?: FileCreatePayloadResolvers<ContextType>;
  FileDeletePayload?: FileDeletePayloadResolvers<ContextType>;
  FileEdge?: FileEdgeResolvers<ContextType>;
  FileOperationResult?: FileOperationResultResolvers<ContextType>;
  FileUpdatePayload?: FileUpdatePayloadResolvers<ContextType>;
  FileUploadFromUrlItem?: FileUploadFromUrlItemResolvers<ContextType>;
  FileUploadFromUrlJob?: FileUploadFromUrlJobResolvers<ContextType>;
  FileUploadFromUrlPayload?: FileUploadFromUrlPayloadResolvers<ContextType>;
  FileUploadPayload?: FileUploadPayloadResolvers<ContextType>;
  FileUsageCount?: FileUsageCountResolvers<ContextType>;
  FileUsageSummary?: FileUsageSummaryResolvers<ContextType>;
  GenericUserError?: GenericUserErrorResolvers<ContextType>;
  JSON?: GraphQLScalarType;
  LocalDateTime?: GraphQLScalarType;
  LocaleCode?: LocaleCodeResolvers;
  MediaDimensions?: MediaDimensionsResolvers<ContextType>;
  MediaSource?: MediaSourceResolvers<ContextType>;
  Mutation?: MutationResolvers<ContextType>;
  Node?: NodeResolvers<ContextType>;
  PageInfo?: PageInfoResolvers<ContextType>;
  Query?: QueryResolvers<ContextType>;
  S3ObjectData?: S3ObjectDataResolvers<ContextType>;
  URL?: GraphQLScalarType;
  Upload?: GraphQLScalarType;
  UserError?: UserErrorResolvers<ContextType>;
}>;

