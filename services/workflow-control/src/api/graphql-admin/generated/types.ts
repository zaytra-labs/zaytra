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
export type RequireFields<T, K extends keyof T> = Omit<T, K> & { [P in K]-?: NonNullable<T[P]> };
export type EnumResolverSignature<T, AllowedValues = any> = { [key in keyof T]?: AllowedValues };
/** All built-in and custom scalars, mapped to their actual values */
export type Scalars = {
  ID: { input: string; output: string; }
  String: { input: string; output: string; }
  Boolean: { input: boolean; output: boolean; }
  Int: { input: number; output: number; }
  Float: { input: number; output: number; }
  /** An arbitrary-size integer serialized as a decimal string. */
  BigInt: { input: string; output: string; }
  /** An ISO 8601 date-time string. */
  DateTime: { input: string; output: string | Date; }
  /** An arbitrary-precision signed decimal serialized as a string. */
  Decimal: { input: string; output: string; }
  /** A syntactically valid email address. */
  Email: { input: string; output: string; }
  /** A JSON-serializable value with secrets excluded. */
  JSON: { input: Record<string, unknown>; output: Record<string, unknown>; }
  /** An absolute RFC 3986 or RFC 3987 URL string. */
  URL: { input: string; output: string; }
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

/**
 * A configured DBOS execution source.
 *
 * This is not an IAM Application or an installable Zaytra App. Its immutable identity points to one
 * DBOS system database and application name in one environment.
 */
export type DbosApplication = Node & {
  __typename?: 'DbosApplication';
  /** The application has a healthy executor able to execute control commands. */
  controlAvailable: Scalars['Boolean']['output'];
  createdAt: Scalars['DateTime']['output'];
  enabled: Scalars['Boolean']['output'];
  environment: Scalars['String']['output'];
  executorTimeoutSeconds: Scalars['Int']['output'];
  executors: DbosExecutorConnection;
  id: Scalars['ID']['output'];
  /** Metrics reported by a connected executor for an explicit time range. */
  metrics: Array<DbosMetric>;
  name: Scalars['String']['output'];
  /** Returns one queue reported by a connected executor. */
  queue: Maybe<DbosQueue>;
  /** Queues reported by a connected executor. */
  queues: Array<DbosQueue>;
  /** Returns one schedule reported by a connected executor. */
  schedule: Maybe<DbosSchedule>;
  /** Schedules reported by a connected executor. */
  schedules: Array<DbosSchedule>;
  /** Aggregated workflow step statistics. */
  stepAggregates: Array<DbosStepAggregate>;
  systemSchema: Scalars['String']['output'];
  updatedAt: Scalars['DateTime']['output'];
  /** Application versions reported by a connected executor. */
  versions: Array<DbosApplicationVersion>;
  /** Aggregated workflow execution statistics. */
  workflowAggregates: Array<DbosWorkflowAggregate>;
  workflowDefinitions: DbosWorkflowDefinitionConnection;
  workflows: DbosWorkflowConnection;
};


/**
 * A configured DBOS execution source.
 *
 * This is not an IAM Application or an installable Zaytra App. Its immutable identity points to one
 * DBOS system database and application name in one environment.
 */
export type DbosApplicationExecutorsArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  orderBy?: InputMaybe<Array<DbosExecutorOrderByInput>>;
  where?: InputMaybe<DbosExecutorWhereInput>;
};


/**
 * A configured DBOS execution source.
 *
 * This is not an IAM Application or an installable Zaytra App. Its immutable identity points to one
 * DBOS system database and application name in one environment.
 */
export type DbosApplicationMetricsArgs = {
  input: DbosMetricsInput;
};


/**
 * A configured DBOS execution source.
 *
 * This is not an IAM Application or an installable Zaytra App. Its immutable identity points to one
 * DBOS system database and application name in one environment.
 */
export type DbosApplicationQueueArgs = {
  name: Scalars['String']['input'];
};


/**
 * A configured DBOS execution source.
 *
 * This is not an IAM Application or an installable Zaytra App. Its immutable identity points to one
 * DBOS system database and application name in one environment.
 */
export type DbosApplicationScheduleArgs = {
  name: Scalars['String']['input'];
};


/**
 * A configured DBOS execution source.
 *
 * This is not an IAM Application or an installable Zaytra App. Its immutable identity points to one
 * DBOS system database and application name in one environment.
 */
export type DbosApplicationSchedulesArgs = {
  where?: InputMaybe<DbosScheduleWhereInput>;
};


/**
 * A configured DBOS execution source.
 *
 * This is not an IAM Application or an installable Zaytra App. Its immutable identity points to one
 * DBOS system database and application name in one environment.
 */
export type DbosApplicationStepAggregatesArgs = {
  input: DbosStepAggregateInput;
};


/**
 * A configured DBOS execution source.
 *
 * This is not an IAM Application or an installable Zaytra App. Its immutable identity points to one
 * DBOS system database and application name in one environment.
 */
export type DbosApplicationWorkflowAggregatesArgs = {
  input: DbosWorkflowAggregateInput;
};


/**
 * A configured DBOS execution source.
 *
 * This is not an IAM Application or an installable Zaytra App. Its immutable identity points to one
 * DBOS system database and application name in one environment.
 */
export type DbosApplicationWorkflowDefinitionsArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  orderBy?: InputMaybe<Array<DbosWorkflowDefinitionOrderByInput>>;
  where?: InputMaybe<DbosWorkflowDefinitionWhereInput>;
};


/**
 * A configured DBOS execution source.
 *
 * This is not an IAM Application or an installable Zaytra App. Its immutable identity points to one
 * DBOS system database and application name in one environment.
 */
export type DbosApplicationWorkflowsArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  orderBy?: InputMaybe<Array<DbosWorkflowOrderByInput>>;
  where?: InputMaybe<DbosWorkflowWhereInput>;
};

export type DbosApplicationConnection = {
  __typename?: 'DbosApplicationConnection';
  edges: Array<DbosApplicationEdge>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export type DbosApplicationEdge = {
  __typename?: 'DbosApplicationEdge';
  cursor: Scalars['String']['output'];
  node: DbosApplication;
};

/** Ordering configuration for DbosApplication */
export type DbosApplicationOrderByInput = {
  /** Sort direction */
  direction: SortDirection;
  /** Field to order by */
  field: DbosApplicationOrderField;
};

/** Fields available for sorting DbosApplication */
export enum DbosApplicationOrderField {
  /** Sort by createdAt */
  CreatedAt = 'createdAt',
  /** Sort by enabled */
  Enabled = 'enabled',
  /** Sort by environment */
  Environment = 'environment',
  /** Sort by executorTimeoutSeconds */
  ExecutorTimeoutSeconds = 'executorTimeoutSeconds',
  /** Sort by name */
  Name = 'name',
  /** Sort by systemSchema */
  SystemSchema = 'systemSchema',
  /** Sort by updatedAt */
  UpdatedAt = 'updatedAt'
}

export type DbosApplicationVersion = {
  __typename?: 'DbosApplicationVersion';
  createdAt: Scalars['DateTime']['output'];
  id: Scalars['String']['output'];
  name: Scalars['String']['output'];
  versionTimestamp: Scalars['DateTime']['output'];
};

/** Filter conditions for DbosApplication */
export type DbosApplicationWhereInput = {
  /** Logical AND of multiple conditions */
  _and?: InputMaybe<Array<DbosApplicationWhereInput>>;
  /** Negate the condition */
  _not?: InputMaybe<DbosApplicationWhereInput>;
  /** Logical OR of multiple conditions */
  _or?: InputMaybe<Array<DbosApplicationWhereInput>>;
  /** Filter by createdAt */
  createdAt?: InputMaybe<DateTimeFilter>;
  /** Filter by enabled */
  enabled?: InputMaybe<BooleanFilter>;
  /** Filter by environment */
  environment?: InputMaybe<StringFilter>;
  /** Filter by executorTimeoutSeconds */
  executorTimeoutSeconds?: InputMaybe<IntFilter>;
  /** Filter by name */
  name?: InputMaybe<StringFilter>;
  /** Filter by systemSchema */
  systemSchema?: InputMaybe<StringFilter>;
  /** Filter by updatedAt */
  updatedAt?: InputMaybe<DateTimeFilter>;
};

/** Observed executor response. A transport error does not prove the absence of an external effect. */
export type DbosCommandPayload = {
  __typename?: 'DbosCommandPayload';
  newWorkflowId: Maybe<Scalars['String']['output']>;
  result: Maybe<Scalars['JSON']['output']>;
  success: Scalars['Boolean']['output'];
  userErrors: Array<GenericUserError>;
};

/** One immutable incarnation of a DBOS executor process. */
export type DbosExecutor = Node & {
  __typename?: 'DbosExecutor';
  application: DbosApplication;
  applicationVersion: Scalars['String']['output'];
  capabilities: Scalars['JSON']['output'];
  disconnectedAt: Maybe<Scalars['DateTime']['output']>;
  executorId: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  instance: Scalars['String']['output'];
  lastHeartbeatAt: Scalars['DateTime']['output'];
  registeredAt: Scalars['DateTime']['output'];
  retiredAt: Maybe<Scalars['DateTime']['output']>;
  runtime: Scalars['String']['output'];
  state: DbosExecutorState;
};

export type DbosExecutorConnection = {
  __typename?: 'DbosExecutorConnection';
  edges: Array<DbosExecutorEdge>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export type DbosExecutorEdge = {
  __typename?: 'DbosExecutorEdge';
  cursor: Scalars['String']['output'];
  node: DbosExecutor;
};

/** Ordering configuration for DbosExecutor */
export type DbosExecutorOrderByInput = {
  /** Sort direction */
  direction: SortDirection;
  /** Field to order by */
  field: DbosExecutorOrderField;
};

/** Fields available for sorting DbosExecutor */
export enum DbosExecutorOrderField {
  /** Sort by applicationVersion */
  ApplicationVersion = 'applicationVersion',
  /** Sort by disconnectedAt */
  DisconnectedAt = 'disconnectedAt',
  /** Sort by executorId */
  ExecutorId = 'executorId',
  /** Sort by instance */
  Instance = 'instance',
  /** Sort by lastHeartbeatAt */
  LastHeartbeatAt = 'lastHeartbeatAt',
  /** Sort by registeredAt */
  RegisteredAt = 'registeredAt',
  /** Sort by retiredAt */
  RetiredAt = 'retiredAt',
  /** Sort by runtime */
  Runtime = 'runtime',
  /** Sort by state */
  State = 'state'
}

export type DbosExecutorRecoverInput = {
  /**
   * Global ID of the exact executor incarnation to recover.
   *
   * The stable DBOS executor ID is resolved from that incarnation and is not accepted from input.
   */
  executorIncarnationId: Scalars['ID']['input'];
  reason?: InputMaybe<Scalars['String']['input']>;
};

export enum DbosExecutorState {
  Connected = 'CONNECTED',
  Dead = 'DEAD',
  Disconnected = 'DISCONNECTED',
  Retired = 'RETIRED'
}

/** Filter conditions for DbosExecutor */
export type DbosExecutorWhereInput = {
  /** Logical AND of multiple conditions */
  _and?: InputMaybe<Array<DbosExecutorWhereInput>>;
  /** Negate the condition */
  _not?: InputMaybe<DbosExecutorWhereInput>;
  /** Logical OR of multiple conditions */
  _or?: InputMaybe<Array<DbosExecutorWhereInput>>;
  /** Filter by applicationVersion */
  applicationVersion?: InputMaybe<StringFilter>;
  /** Filter by disconnectedAt */
  disconnectedAt?: InputMaybe<DateTimeFilter>;
  /** Filter by executorId */
  executorId?: InputMaybe<StringFilter>;
  /** Filter by instance */
  instance?: InputMaybe<StringFilter>;
  /** Filter by lastHeartbeatAt */
  lastHeartbeatAt?: InputMaybe<DateTimeFilter>;
  /** Filter by registeredAt */
  registeredAt?: InputMaybe<DateTimeFilter>;
  /** Filter by retiredAt */
  retiredAt?: InputMaybe<DateTimeFilter>;
  /** Filter by runtime */
  runtime?: InputMaybe<StringFilter>;
  /** Filter by state */
  state?: InputMaybe<StringFilter>;
};

export type DbosMetric = {
  __typename?: 'DbosMetric';
  name: Scalars['String']['output'];
  type: Scalars['String']['output'];
  value: Scalars['Float']['output'];
};

export type DbosMetricsInput = {
  from: Scalars['DateTime']['input'];
  metricClass: Scalars['String']['input'];
  to: Scalars['DateTime']['input'];
};

export type DbosQueue = {
  __typename?: 'DbosQueue';
  application: DbosApplication;
  concurrency: Maybe<Scalars['Int']['output']>;
  name: Scalars['String']['output'];
  partitionConcurrency: Maybe<Scalars['Int']['output']>;
  partitionRateLimit: Maybe<DbosQueueRateLimit>;
  partitionWorkerConcurrency: Maybe<Scalars['Int']['output']>;
  partitioned: Scalars['Boolean']['output'];
  pollingIntervalSeconds: Scalars['Float']['output'];
  priorityEnabled: Scalars['Boolean']['output'];
  rateLimit: Maybe<DbosQueueRateLimit>;
  workerConcurrency: Maybe<Scalars['Int']['output']>;
};

export type DbosQueueRateLimit = {
  __typename?: 'DbosQueueRateLimit';
  limitPerPeriod: Scalars['Int']['output'];
  periodSeconds: Scalars['Int']['output'];
};

export type DbosSchedule = {
  __typename?: 'DbosSchedule';
  application: DbosApplication;
  automaticBackfill: Scalars['Boolean']['output'];
  context: Maybe<Scalars['JSON']['output']>;
  cronExpression: Scalars['String']['output'];
  id: Scalars['String']['output'];
  lastFiredAt: Maybe<Scalars['DateTime']['output']>;
  name: Scalars['String']['output'];
  queueName: Maybe<Scalars['String']['output']>;
  status: Scalars['String']['output'];
  timezone: Maybe<Scalars['String']['output']>;
  workflowClassName: Maybe<Scalars['String']['output']>;
  workflowName: Scalars['String']['output'];
};

export type DbosScheduleWhereInput = {
  includeContext?: InputMaybe<Scalars['Boolean']['input']>;
  namePrefixes?: InputMaybe<Array<Scalars['String']['input']>>;
  statuses?: InputMaybe<Array<Scalars['String']['input']>>;
  workflowNames?: InputMaybe<Array<Scalars['String']['input']>>;
};

export type DbosStepAggregate = {
  __typename?: 'DbosStepAggregate';
  count: Maybe<Scalars['BigInt']['output']>;
  group: Scalars['JSON']['output'];
  maximumDurationMilliseconds: Maybe<Scalars['BigInt']['output']>;
};

export type DbosStepAggregateInput = {
  completedFrom?: InputMaybe<Scalars['DateTime']['input']>;
  completedTo?: InputMaybe<Scalars['DateTime']['input']>;
  functionNames?: InputMaybe<Array<Scalars['String']['input']>>;
  groupByFunctionName?: InputMaybe<Scalars['Boolean']['input']>;
  groupByStatus?: InputMaybe<Scalars['Boolean']['input']>;
  includeCount?: InputMaybe<Scalars['Boolean']['input']>;
  includeMaximumDurationMilliseconds?: InputMaybe<Scalars['Boolean']['input']>;
  statuses?: InputMaybe<Array<Scalars['String']['input']>>;
  timeBucketMilliseconds?: InputMaybe<Scalars['BigInt']['input']>;
  workflowIdPrefixes?: InputMaybe<Array<Scalars['String']['input']>>;
};

/** An observed DBOS workflow execution. */
export type DbosWorkflow = Node & {
  __typename?: 'DbosWorkflow';
  application: DbosApplication;
  applicationVersion: Maybe<Scalars['String']['output']>;
  attributes: Scalars['JSON']['output'];
  completedAt: Maybe<Scalars['DateTime']['output']>;
  createdAt: Scalars['DateTime']['output'];
  deadlineAt: Maybe<Scalars['DateTime']['output']>;
  deduplicationId: Maybe<Scalars['String']['output']>;
  delayUntil: Maybe<Scalars['DateTime']['output']>;
  dequeuedAt: Maybe<Scalars['DateTime']['output']>;
  error: Maybe<Scalars['JSON']['output']>;
  events: Array<DbosWorkflowEvent>;
  executorId: Maybe<Scalars['String']['output']>;
  forkedFrom: Maybe<DbosWorkflow>;
  /** Opaque Zaytra global ID containing the DBOS application and workflow identity. */
  id: Scalars['ID']['output'];
  input: Maybe<Scalars['JSON']['output']>;
  notifications: Array<DbosWorkflowNotification>;
  output: Maybe<Scalars['JSON']['output']>;
  parent: Maybe<DbosWorkflow>;
  priority: Maybe<Scalars['Int']['output']>;
  project: Maybe<Project>;
  queueName: Maybe<Scalars['String']['output']>;
  queuePartitionKey: Maybe<Scalars['String']['output']>;
  recoveryAttempts: Scalars['Int']['output'];
  request: Maybe<Scalars['JSON']['output']>;
  scheduleName: Maybe<Scalars['String']['output']>;
  service: Maybe<Scalars['String']['output']>;
  sourceUpdatedAt: Maybe<Scalars['DateTime']['output']>;
  status: Scalars['String']['output'];
  steps: DbosWorkflowStepConnection;
  streams: Array<DbosWorkflowStream>;
  timeoutMilliseconds: Maybe<Scalars['BigInt']['output']>;
  wasForkedFrom: Scalars['Boolean']['output'];
  workflowClassName: Scalars['String']['output'];
  workflowConfigName: Maybe<Scalars['String']['output']>;
  /** Original opaque workflow ID assigned by DBOS. */
  workflowId: Scalars['String']['output'];
  workflowName: Scalars['String']['output'];
};


/** An observed DBOS workflow execution. */
export type DbosWorkflowStepsArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  includeOutput?: InputMaybe<Scalars['Boolean']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
};

export type DbosWorkflowAggregate = {
  __typename?: 'DbosWorkflowAggregate';
  count: Maybe<Scalars['BigInt']['output']>;
  earliestCreatedAt: Maybe<Scalars['DateTime']['output']>;
  group: Scalars['JSON']['output'];
  maximumQueueWaitMilliseconds: Maybe<Scalars['BigInt']['output']>;
  maximumTotalLatencyMilliseconds: Maybe<Scalars['BigInt']['output']>;
};

export type DbosWorkflowAggregateInput = {
  groupByApplicationVersion?: InputMaybe<Scalars['Boolean']['input']>;
  groupByExecutorId?: InputMaybe<Scalars['Boolean']['input']>;
  groupByQueueName?: InputMaybe<Scalars['Boolean']['input']>;
  groupByStatus?: InputMaybe<Scalars['Boolean']['input']>;
  groupByWorkflowName?: InputMaybe<Scalars['Boolean']['input']>;
  includeCount?: InputMaybe<Scalars['Boolean']['input']>;
  includeEarliestCreatedAt?: InputMaybe<Scalars['Boolean']['input']>;
  includeMaximumQueueWaitMilliseconds?: InputMaybe<Scalars['Boolean']['input']>;
  includeMaximumTotalLatencyMilliseconds?: InputMaybe<Scalars['Boolean']['input']>;
  timeBucketMilliseconds?: InputMaybe<Scalars['BigInt']['input']>;
  where?: InputMaybe<DbosWorkflowWhereInput>;
};

export type DbosWorkflowCancelInput = {
  cancelChildren?: InputMaybe<Scalars['Boolean']['input']>;
  reason?: InputMaybe<Scalars['String']['input']>;
  workflowId: Scalars['ID']['input'];
};

export type DbosWorkflowConnection = {
  __typename?: 'DbosWorkflowConnection';
  edges: Array<DbosWorkflowEdge>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export type DbosWorkflowDefinition = {
  __typename?: 'DbosWorkflowDefinition';
  application: DbosApplication;
  applicationVersion: Scalars['String']['output'];
  metadata: Scalars['JSON']['output'];
  queueName: Maybe<Scalars['String']['output']>;
  service: Scalars['String']['output'];
  workerGroup: Scalars['String']['output'];
  workflowClassName: Scalars['String']['output'];
  workflowName: Scalars['String']['output'];
};

export type DbosWorkflowDefinitionConnection = {
  __typename?: 'DbosWorkflowDefinitionConnection';
  edges: Array<DbosWorkflowDefinitionEdge>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export type DbosWorkflowDefinitionEdge = {
  __typename?: 'DbosWorkflowDefinitionEdge';
  cursor: Scalars['String']['output'];
  node: DbosWorkflowDefinition;
};

/** Ordering configuration for DbosWorkflowDefinition */
export type DbosWorkflowDefinitionOrderByInput = {
  /** Sort direction */
  direction: SortDirection;
  /** Field to order by */
  field: DbosWorkflowDefinitionOrderField;
};

/** Fields available for sorting DbosWorkflowDefinition */
export enum DbosWorkflowDefinitionOrderField {
  /** Sort by applicationVersion */
  ApplicationVersion = 'applicationVersion',
  /** Sort by queueName */
  QueueName = 'queueName',
  /** Sort by service */
  Service = 'service',
  /** Sort by workerGroup */
  WorkerGroup = 'workerGroup',
  /** Sort by workflowClassName */
  WorkflowClassName = 'workflowClassName',
  /** Sort by workflowName */
  WorkflowName = 'workflowName'
}

/** Filter conditions for DbosWorkflowDefinition */
export type DbosWorkflowDefinitionWhereInput = {
  /** Logical AND of multiple conditions */
  _and?: InputMaybe<Array<DbosWorkflowDefinitionWhereInput>>;
  /** Negate the condition */
  _not?: InputMaybe<DbosWorkflowDefinitionWhereInput>;
  /** Logical OR of multiple conditions */
  _or?: InputMaybe<Array<DbosWorkflowDefinitionWhereInput>>;
  /** Filter by applicationVersion */
  applicationVersion?: InputMaybe<StringFilter>;
  /** Filter by queueName */
  queueName?: InputMaybe<StringFilter>;
  /** Filter by service */
  service?: InputMaybe<StringFilter>;
  /** Filter by workerGroup */
  workerGroup?: InputMaybe<StringFilter>;
  /** Filter by workflowClassName */
  workflowClassName?: InputMaybe<StringFilter>;
  /** Filter by workflowName */
  workflowName?: InputMaybe<StringFilter>;
};

export type DbosWorkflowEdge = {
  __typename?: 'DbosWorkflowEdge';
  cursor: Scalars['String']['output'];
  node: DbosWorkflow;
};

export type DbosWorkflowEvent = {
  __typename?: 'DbosWorkflowEvent';
  key: Scalars['String']['output'];
  value: Maybe<Scalars['JSON']['output']>;
};

export type DbosWorkflowForkInput = {
  applicationVersion?: InputMaybe<Scalars['String']['input']>;
  newWorkflowId?: InputMaybe<Scalars['String']['input']>;
  queueName?: InputMaybe<Scalars['String']['input']>;
  queuePartitionKey?: InputMaybe<Scalars['String']['input']>;
  reason?: InputMaybe<Scalars['String']['input']>;
  startStep: Scalars['Int']['input'];
  workflowId: Scalars['ID']['input'];
};

export type DbosWorkflowNotification = {
  __typename?: 'DbosWorkflowNotification';
  consumed: Scalars['Boolean']['output'];
  createdAt: Scalars['DateTime']['output'];
  message: Maybe<Scalars['JSON']['output']>;
  topic: Maybe<Scalars['String']['output']>;
};

/** Ordering configuration for DbosWorkflow */
export type DbosWorkflowOrderByInput = {
  /** Sort direction */
  direction: SortDirection;
  /** Field to order by */
  field: DbosWorkflowOrderField;
};

/** Fields available for sorting DbosWorkflow */
export enum DbosWorkflowOrderField {
  /** Sort by applicationVersion */
  ApplicationVersion = 'applicationVersion',
  /** Sort by completedAt */
  CompletedAt = 'completedAt',
  /** Sort by createdAt */
  CreatedAt = 'createdAt',
  /** Sort by executorId */
  ExecutorId = 'executorId',
  /** Sort by forkedFromWorkflowId */
  ForkedFromWorkflowId = 'forkedFromWorkflowId',
  /** Sort by parentWorkflowId */
  ParentWorkflowId = 'parentWorkflowId',
  /** Sort by queueName */
  QueueName = 'queueName',
  /** Sort by recoveryAttempts */
  RecoveryAttempts = 'recoveryAttempts',
  /** Sort by service */
  Service = 'service',
  /** Sort by sourceUpdatedAt */
  SourceUpdatedAt = 'sourceUpdatedAt',
  /** Sort by status */
  Status = 'status',
  /** Sort by workflowClassName */
  WorkflowClassName = 'workflowClassName',
  /** Sort by workflowId */
  WorkflowId = 'workflowId',
  /** Sort by workflowName */
  WorkflowName = 'workflowName'
}

export type DbosWorkflowResumeInput = {
  queueName?: InputMaybe<Scalars['String']['input']>;
  reason?: InputMaybe<Scalars['String']['input']>;
  workflowId: Scalars['ID']['input'];
};

export type DbosWorkflowStep = {
  __typename?: 'DbosWorkflowStep';
  childWorkflow: Maybe<DbosWorkflow>;
  completedAt: Maybe<Scalars['DateTime']['output']>;
  error: Maybe<Scalars['JSON']['output']>;
  functionId: Scalars['Int']['output'];
  name: Scalars['String']['output'];
  output: Maybe<Scalars['JSON']['output']>;
  startedAt: Maybe<Scalars['DateTime']['output']>;
};

export type DbosWorkflowStepConnection = {
  __typename?: 'DbosWorkflowStepConnection';
  edges: Array<DbosWorkflowStepEdge>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export type DbosWorkflowStepEdge = {
  __typename?: 'DbosWorkflowStepEdge';
  cursor: Scalars['String']['output'];
  node: DbosWorkflowStep;
};

export type DbosWorkflowStream = {
  __typename?: 'DbosWorkflowStream';
  key: Scalars['String']['output'];
  values: Array<Scalars['JSON']['output']>;
};

/** Filter conditions for DbosWorkflow */
export type DbosWorkflowWhereInput = {
  /** Logical AND of multiple conditions */
  _and?: InputMaybe<Array<DbosWorkflowWhereInput>>;
  /** Negate the condition */
  _not?: InputMaybe<DbosWorkflowWhereInput>;
  /** Logical OR of multiple conditions */
  _or?: InputMaybe<Array<DbosWorkflowWhereInput>>;
  /** Filter by applicationVersion */
  applicationVersion?: InputMaybe<StringFilter>;
  /** Filter by completedAt */
  completedAt?: InputMaybe<DateTimeFilter>;
  /** Filter by createdAt */
  createdAt?: InputMaybe<DateTimeFilter>;
  /** Filter by executorId */
  executorId?: InputMaybe<StringFilter>;
  /** Filter by forkedFromWorkflowId */
  forkedFromWorkflowId?: InputMaybe<StringFilter>;
  /** Filter by parentWorkflowId */
  parentWorkflowId?: InputMaybe<StringFilter>;
  /** Filter by queueName */
  queueName?: InputMaybe<StringFilter>;
  /** Filter by recoveryAttempts */
  recoveryAttempts?: InputMaybe<IntFilter>;
  /** Filter by service */
  service?: InputMaybe<StringFilter>;
  /** Filter by sourceUpdatedAt */
  sourceUpdatedAt?: InputMaybe<DateTimeFilter>;
  /** Filter by status */
  status?: InputMaybe<StringFilter>;
  /** Filter by workflowClassName */
  workflowClassName?: InputMaybe<StringFilter>;
  /** Filter by workflowId */
  workflowId?: InputMaybe<StringFilter>;
  /** Filter by workflowName */
  workflowName?: InputMaybe<StringFilter>;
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

export { LocaleCode };

export type Mutation = {
  __typename?: 'Mutation';
  /** DBOS commands authorized by the current Admin context, with the immediate executor response. */
  workflowControlMutation: WorkflowControlMutation;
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

export type Project = {
  __typename?: 'Project';
  dbosWorkflows: DbosWorkflowConnection;
  id: Scalars['ID']['output'];
};


export type ProjectDbosWorkflowsArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  orderBy?: InputMaybe<Array<DbosWorkflowOrderByInput>>;
  where?: InputMaybe<DbosWorkflowWhereInput>;
};

export type Query = {
  __typename?: 'Query';
  /**
   * DBOS control-plane queries visible in the current IAM and project context.
   *
   * Authorization and tenant scope are resolved from the trusted Admin request context. This API
   * does not own users, organizations, memberships, roles, permissions, or API tokens.
   */
  workflowControlQuery: WorkflowControlQuery;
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

export type WorkflowControlMutation = {
  __typename?: 'WorkflowControlMutation';
  /** Requests recovery of workflows owned by a executor incarnation declared dead after its timeout. */
  executorRecover: DbosCommandPayload;
  /** Requests cancellation of a workflow. */
  workflowCancel: DbosCommandPayload;
  /** Requests creation of a new workflow execution forked from an existing workflow. */
  workflowFork: DbosCommandPayload;
  /** Requests resumption of a cancelled or interrupted workflow. */
  workflowResume: DbosCommandPayload;
};


export type WorkflowControlMutationExecutorRecoverArgs = {
  input: DbosExecutorRecoverInput;
};


export type WorkflowControlMutationWorkflowCancelArgs = {
  input: DbosWorkflowCancelInput;
};


export type WorkflowControlMutationWorkflowForkArgs = {
  input: DbosWorkflowForkInput;
};


export type WorkflowControlMutationWorkflowResumeArgs = {
  input: DbosWorkflowResumeInput;
};

export type WorkflowControlQuery = {
  __typename?: 'WorkflowControlQuery';
  /** Returns a DBOS application source by its global ID when it is visible to the caller. */
  application: Maybe<DbosApplication>;
  /** Lists DBOS application sources visible to the caller. */
  applications: DbosApplicationConnection;
  /** Returns an executor incarnation by its global ID. */
  executor: Maybe<DbosExecutor>;
  /** Returns an observed workflow by its global ID. */
  workflow: Maybe<DbosWorkflow>;
};


export type WorkflowControlQueryApplicationArgs = {
  id: Scalars['ID']['input'];
};


export type WorkflowControlQueryApplicationsArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  orderBy?: InputMaybe<Array<DbosApplicationOrderByInput>>;
  where?: InputMaybe<DbosApplicationWhereInput>;
};


export type WorkflowControlQueryExecutorArgs = {
  id: Scalars['ID']['input'];
};


export type WorkflowControlQueryWorkflowArgs = {
  id: Scalars['ID']['input'];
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
  Node: ( DbosApplication ) | ( DbosExecutor ) | ( DbosWorkflow );
  UserError: ( GenericUserError );
}>;

/** Mapping between all available schema types and the resolvers types */
export type ResolversTypes = ResolversObject<{
  BigInt: ResolverTypeWrapper<Scalars['BigInt']['output']>;
  BooleanFilter: BooleanFilter;
  Boolean: ResolverTypeWrapper<Scalars['Boolean']['output']>;
  DateTime: ResolverTypeWrapper<Scalars['DateTime']['output']>;
  DateTimeFilter: DateTimeFilter;
  DbosApplication: ResolverTypeWrapper<DbosApplication>;
  String: ResolverTypeWrapper<Scalars['String']['output']>;
  Int: ResolverTypeWrapper<Scalars['Int']['output']>;
  ID: ResolverTypeWrapper<Scalars['ID']['output']>;
  DbosApplicationConnection: ResolverTypeWrapper<DbosApplicationConnection>;
  DbosApplicationEdge: ResolverTypeWrapper<DbosApplicationEdge>;
  DbosApplicationOrderByInput: DbosApplicationOrderByInput;
  DbosApplicationOrderField: DbosApplicationOrderField;
  DbosApplicationVersion: ResolverTypeWrapper<DbosApplicationVersion>;
  DbosApplicationWhereInput: DbosApplicationWhereInput;
  DbosCommandPayload: ResolverTypeWrapper<DbosCommandPayload>;
  DbosExecutor: ResolverTypeWrapper<DbosExecutor>;
  DbosExecutorConnection: ResolverTypeWrapper<DbosExecutorConnection>;
  DbosExecutorEdge: ResolverTypeWrapper<DbosExecutorEdge>;
  DbosExecutorOrderByInput: DbosExecutorOrderByInput;
  DbosExecutorOrderField: DbosExecutorOrderField;
  DbosExecutorRecoverInput: DbosExecutorRecoverInput;
  DbosExecutorState: DbosExecutorState;
  DbosExecutorWhereInput: DbosExecutorWhereInput;
  DbosMetric: ResolverTypeWrapper<DbosMetric>;
  Float: ResolverTypeWrapper<Scalars['Float']['output']>;
  DbosMetricsInput: DbosMetricsInput;
  DbosQueue: ResolverTypeWrapper<DbosQueue>;
  DbosQueueRateLimit: ResolverTypeWrapper<DbosQueueRateLimit>;
  DbosSchedule: ResolverTypeWrapper<DbosSchedule>;
  DbosScheduleWhereInput: DbosScheduleWhereInput;
  DbosStepAggregate: ResolverTypeWrapper<DbosStepAggregate>;
  DbosStepAggregateInput: DbosStepAggregateInput;
  DbosWorkflow: ResolverTypeWrapper<DbosWorkflow>;
  DbosWorkflowAggregate: ResolverTypeWrapper<DbosWorkflowAggregate>;
  DbosWorkflowAggregateInput: DbosWorkflowAggregateInput;
  DbosWorkflowCancelInput: DbosWorkflowCancelInput;
  DbosWorkflowConnection: ResolverTypeWrapper<DbosWorkflowConnection>;
  DbosWorkflowDefinition: ResolverTypeWrapper<DbosWorkflowDefinition>;
  DbosWorkflowDefinitionConnection: ResolverTypeWrapper<DbosWorkflowDefinitionConnection>;
  DbosWorkflowDefinitionEdge: ResolverTypeWrapper<DbosWorkflowDefinitionEdge>;
  DbosWorkflowDefinitionOrderByInput: DbosWorkflowDefinitionOrderByInput;
  DbosWorkflowDefinitionOrderField: DbosWorkflowDefinitionOrderField;
  DbosWorkflowDefinitionWhereInput: DbosWorkflowDefinitionWhereInput;
  DbosWorkflowEdge: ResolverTypeWrapper<DbosWorkflowEdge>;
  DbosWorkflowEvent: ResolverTypeWrapper<DbosWorkflowEvent>;
  DbosWorkflowForkInput: DbosWorkflowForkInput;
  DbosWorkflowNotification: ResolverTypeWrapper<DbosWorkflowNotification>;
  DbosWorkflowOrderByInput: DbosWorkflowOrderByInput;
  DbosWorkflowOrderField: DbosWorkflowOrderField;
  DbosWorkflowResumeInput: DbosWorkflowResumeInput;
  DbosWorkflowStep: ResolverTypeWrapper<DbosWorkflowStep>;
  DbosWorkflowStepConnection: ResolverTypeWrapper<DbosWorkflowStepConnection>;
  DbosWorkflowStepEdge: ResolverTypeWrapper<DbosWorkflowStepEdge>;
  DbosWorkflowStream: ResolverTypeWrapper<DbosWorkflowStream>;
  DbosWorkflowWhereInput: DbosWorkflowWhereInput;
  Decimal: ResolverTypeWrapper<Scalars['Decimal']['output']>;
  Email: ResolverTypeWrapper<Scalars['Email']['output']>;
  FloatFilter: FloatFilter;
  GenericUserError: ResolverTypeWrapper<GenericUserError>;
  IDFilter: IdFilter;
  IntFilter: IntFilter;
  JSON: ResolverTypeWrapper<Scalars['JSON']['output']>;
  LocaleCode: LocaleCode;
  Mutation: ResolverTypeWrapper<{}>;
  Node: ResolverTypeWrapper<ResolversInterfaceTypes<ResolversTypes>['Node']>;
  PageInfo: ResolverTypeWrapper<PageInfo>;
  Project: ResolverTypeWrapper<Project>;
  Query: ResolverTypeWrapper<{}>;
  SortDirection: SortDirection;
  StringFilter: StringFilter;
  URL: ResolverTypeWrapper<Scalars['URL']['output']>;
  UserError: ResolverTypeWrapper<ResolversInterfaceTypes<ResolversTypes>['UserError']>;
  WorkflowControlMutation: ResolverTypeWrapper<WorkflowControlMutation>;
  WorkflowControlQuery: ResolverTypeWrapper<WorkflowControlQuery>;
}>;

/** Mapping between all available schema types and the resolvers parents */
export type ResolversParentTypes = ResolversObject<{
  BigInt: Scalars['BigInt']['output'];
  BooleanFilter: BooleanFilter;
  Boolean: Scalars['Boolean']['output'];
  DateTime: Scalars['DateTime']['output'];
  DateTimeFilter: DateTimeFilter;
  DbosApplication: DbosApplication;
  String: Scalars['String']['output'];
  Int: Scalars['Int']['output'];
  ID: Scalars['ID']['output'];
  DbosApplicationConnection: DbosApplicationConnection;
  DbosApplicationEdge: DbosApplicationEdge;
  DbosApplicationOrderByInput: DbosApplicationOrderByInput;
  DbosApplicationVersion: DbosApplicationVersion;
  DbosApplicationWhereInput: DbosApplicationWhereInput;
  DbosCommandPayload: DbosCommandPayload;
  DbosExecutor: DbosExecutor;
  DbosExecutorConnection: DbosExecutorConnection;
  DbosExecutorEdge: DbosExecutorEdge;
  DbosExecutorOrderByInput: DbosExecutorOrderByInput;
  DbosExecutorRecoverInput: DbosExecutorRecoverInput;
  DbosExecutorWhereInput: DbosExecutorWhereInput;
  DbosMetric: DbosMetric;
  Float: Scalars['Float']['output'];
  DbosMetricsInput: DbosMetricsInput;
  DbosQueue: DbosQueue;
  DbosQueueRateLimit: DbosQueueRateLimit;
  DbosSchedule: DbosSchedule;
  DbosScheduleWhereInput: DbosScheduleWhereInput;
  DbosStepAggregate: DbosStepAggregate;
  DbosStepAggregateInput: DbosStepAggregateInput;
  DbosWorkflow: DbosWorkflow;
  DbosWorkflowAggregate: DbosWorkflowAggregate;
  DbosWorkflowAggregateInput: DbosWorkflowAggregateInput;
  DbosWorkflowCancelInput: DbosWorkflowCancelInput;
  DbosWorkflowConnection: DbosWorkflowConnection;
  DbosWorkflowDefinition: DbosWorkflowDefinition;
  DbosWorkflowDefinitionConnection: DbosWorkflowDefinitionConnection;
  DbosWorkflowDefinitionEdge: DbosWorkflowDefinitionEdge;
  DbosWorkflowDefinitionOrderByInput: DbosWorkflowDefinitionOrderByInput;
  DbosWorkflowDefinitionWhereInput: DbosWorkflowDefinitionWhereInput;
  DbosWorkflowEdge: DbosWorkflowEdge;
  DbosWorkflowEvent: DbosWorkflowEvent;
  DbosWorkflowForkInput: DbosWorkflowForkInput;
  DbosWorkflowNotification: DbosWorkflowNotification;
  DbosWorkflowOrderByInput: DbosWorkflowOrderByInput;
  DbosWorkflowResumeInput: DbosWorkflowResumeInput;
  DbosWorkflowStep: DbosWorkflowStep;
  DbosWorkflowStepConnection: DbosWorkflowStepConnection;
  DbosWorkflowStepEdge: DbosWorkflowStepEdge;
  DbosWorkflowStream: DbosWorkflowStream;
  DbosWorkflowWhereInput: DbosWorkflowWhereInput;
  Decimal: Scalars['Decimal']['output'];
  Email: Scalars['Email']['output'];
  FloatFilter: FloatFilter;
  GenericUserError: GenericUserError;
  IDFilter: IdFilter;
  IntFilter: IntFilter;
  JSON: Scalars['JSON']['output'];
  Mutation: {};
  Node: ResolversInterfaceTypes<ResolversParentTypes>['Node'];
  PageInfo: PageInfo;
  Project: Project;
  Query: {};
  StringFilter: StringFilter;
  URL: Scalars['URL']['output'];
  UserError: ResolversInterfaceTypes<ResolversParentTypes>['UserError'];
  WorkflowControlMutation: WorkflowControlMutation;
  WorkflowControlQuery: WorkflowControlQuery;
}>;

export interface BigIntScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['BigInt'], any> {
  name: 'BigInt';
}

export interface DateTimeScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['DateTime'], any> {
  name: 'DateTime';
}

export type DbosApplicationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosApplication'] = ResolversParentTypes['DbosApplication']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['DbosApplication']>, { __typename: 'DbosApplication' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  controlAvailable?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  enabled?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  environment?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  executorTimeoutSeconds?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  executors?: Resolver<ResolversTypes['DbosExecutorConnection'], ParentType, ContextType, Partial<DbosApplicationExecutorsArgs>>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  metrics?: Resolver<Array<ResolversTypes['DbosMetric']>, ParentType, ContextType, RequireFields<DbosApplicationMetricsArgs, 'input'>>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  queue?: Resolver<Maybe<ResolversTypes['DbosQueue']>, ParentType, ContextType, RequireFields<DbosApplicationQueueArgs, 'name'>>;
  queues?: Resolver<Array<ResolversTypes['DbosQueue']>, ParentType, ContextType>;
  schedule?: Resolver<Maybe<ResolversTypes['DbosSchedule']>, ParentType, ContextType, RequireFields<DbosApplicationScheduleArgs, 'name'>>;
  schedules?: Resolver<Array<ResolversTypes['DbosSchedule']>, ParentType, ContextType, Partial<DbosApplicationSchedulesArgs>>;
  stepAggregates?: Resolver<Array<ResolversTypes['DbosStepAggregate']>, ParentType, ContextType, RequireFields<DbosApplicationStepAggregatesArgs, 'input'>>;
  systemSchema?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  updatedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  versions?: Resolver<Array<ResolversTypes['DbosApplicationVersion']>, ParentType, ContextType>;
  workflowAggregates?: Resolver<Array<ResolversTypes['DbosWorkflowAggregate']>, ParentType, ContextType, RequireFields<DbosApplicationWorkflowAggregatesArgs, 'input'>>;
  workflowDefinitions?: Resolver<ResolversTypes['DbosWorkflowDefinitionConnection'], ParentType, ContextType, Partial<DbosApplicationWorkflowDefinitionsArgs>>;
  workflows?: Resolver<ResolversTypes['DbosWorkflowConnection'], ParentType, ContextType, Partial<DbosApplicationWorkflowsArgs>>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosApplicationConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosApplicationConnection'] = ResolversParentTypes['DbosApplicationConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['DbosApplicationEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosApplicationEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosApplicationEdge'] = ResolversParentTypes['DbosApplicationEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['DbosApplication'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosApplicationVersionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosApplicationVersion'] = ResolversParentTypes['DbosApplicationVersion']> = ResolversObject<{
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  versionTimestamp?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosCommandPayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosCommandPayload'] = ResolversParentTypes['DbosCommandPayload']> = ResolversObject<{
  newWorkflowId?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  result?: Resolver<Maybe<ResolversTypes['JSON']>, ParentType, ContextType>;
  success?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosExecutorResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosExecutor'] = ResolversParentTypes['DbosExecutor']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['DbosExecutor']>, { __typename: 'DbosExecutor' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  application?: Resolver<ResolversTypes['DbosApplication'], ParentType, ContextType>;
  applicationVersion?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  capabilities?: Resolver<ResolversTypes['JSON'], ParentType, ContextType>;
  disconnectedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  executorId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  instance?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  lastHeartbeatAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  registeredAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  retiredAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  runtime?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  state?: Resolver<ResolversTypes['DbosExecutorState'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosExecutorConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosExecutorConnection'] = ResolversParentTypes['DbosExecutorConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['DbosExecutorEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosExecutorEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosExecutorEdge'] = ResolversParentTypes['DbosExecutorEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['DbosExecutor'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosMetricResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosMetric'] = ResolversParentTypes['DbosMetric']> = ResolversObject<{
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  type?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  value?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosQueueResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosQueue'] = ResolversParentTypes['DbosQueue']> = ResolversObject<{
  application?: Resolver<ResolversTypes['DbosApplication'], ParentType, ContextType>;
  concurrency?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  partitionConcurrency?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  partitionRateLimit?: Resolver<Maybe<ResolversTypes['DbosQueueRateLimit']>, ParentType, ContextType>;
  partitionWorkerConcurrency?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  partitioned?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  pollingIntervalSeconds?: Resolver<ResolversTypes['Float'], ParentType, ContextType>;
  priorityEnabled?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  rateLimit?: Resolver<Maybe<ResolversTypes['DbosQueueRateLimit']>, ParentType, ContextType>;
  workerConcurrency?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosQueueRateLimitResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosQueueRateLimit'] = ResolversParentTypes['DbosQueueRateLimit']> = ResolversObject<{
  limitPerPeriod?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  periodSeconds?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosScheduleResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosSchedule'] = ResolversParentTypes['DbosSchedule']> = ResolversObject<{
  application?: Resolver<ResolversTypes['DbosApplication'], ParentType, ContextType>;
  automaticBackfill?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  context?: Resolver<Maybe<ResolversTypes['JSON']>, ParentType, ContextType>;
  cronExpression?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  lastFiredAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  queueName?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  timezone?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  workflowClassName?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  workflowName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosStepAggregateResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosStepAggregate'] = ResolversParentTypes['DbosStepAggregate']> = ResolversObject<{
  count?: Resolver<Maybe<ResolversTypes['BigInt']>, ParentType, ContextType>;
  group?: Resolver<ResolversTypes['JSON'], ParentType, ContextType>;
  maximumDurationMilliseconds?: Resolver<Maybe<ResolversTypes['BigInt']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosWorkflowResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosWorkflow'] = ResolversParentTypes['DbosWorkflow']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['DbosWorkflow']>, { __typename: 'DbosWorkflow' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  application?: Resolver<ResolversTypes['DbosApplication'], ParentType, ContextType>;
  applicationVersion?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  attributes?: Resolver<ResolversTypes['JSON'], ParentType, ContextType>;
  completedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  deadlineAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  deduplicationId?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  delayUntil?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  dequeuedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  error?: Resolver<Maybe<ResolversTypes['JSON']>, ParentType, ContextType>;
  events?: Resolver<Array<ResolversTypes['DbosWorkflowEvent']>, ParentType, ContextType>;
  executorId?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  forkedFrom?: Resolver<Maybe<ResolversTypes['DbosWorkflow']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  input?: Resolver<Maybe<ResolversTypes['JSON']>, ParentType, ContextType>;
  notifications?: Resolver<Array<ResolversTypes['DbosWorkflowNotification']>, ParentType, ContextType>;
  output?: Resolver<Maybe<ResolversTypes['JSON']>, ParentType, ContextType>;
  parent?: Resolver<Maybe<ResolversTypes['DbosWorkflow']>, ParentType, ContextType>;
  priority?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  project?: Resolver<Maybe<ResolversTypes['Project']>, ParentType, ContextType>;
  queueName?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  queuePartitionKey?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  recoveryAttempts?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  request?: Resolver<Maybe<ResolversTypes['JSON']>, ParentType, ContextType>;
  scheduleName?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  service?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  sourceUpdatedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  steps?: Resolver<ResolversTypes['DbosWorkflowStepConnection'], ParentType, ContextType, RequireFields<DbosWorkflowStepsArgs, 'includeOutput'>>;
  streams?: Resolver<Array<ResolversTypes['DbosWorkflowStream']>, ParentType, ContextType>;
  timeoutMilliseconds?: Resolver<Maybe<ResolversTypes['BigInt']>, ParentType, ContextType>;
  wasForkedFrom?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  workflowClassName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  workflowConfigName?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  workflowId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  workflowName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosWorkflowAggregateResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosWorkflowAggregate'] = ResolversParentTypes['DbosWorkflowAggregate']> = ResolversObject<{
  count?: Resolver<Maybe<ResolversTypes['BigInt']>, ParentType, ContextType>;
  earliestCreatedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  group?: Resolver<ResolversTypes['JSON'], ParentType, ContextType>;
  maximumQueueWaitMilliseconds?: Resolver<Maybe<ResolversTypes['BigInt']>, ParentType, ContextType>;
  maximumTotalLatencyMilliseconds?: Resolver<Maybe<ResolversTypes['BigInt']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosWorkflowConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosWorkflowConnection'] = ResolversParentTypes['DbosWorkflowConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['DbosWorkflowEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosWorkflowDefinitionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosWorkflowDefinition'] = ResolversParentTypes['DbosWorkflowDefinition']> = ResolversObject<{
  application?: Resolver<ResolversTypes['DbosApplication'], ParentType, ContextType>;
  applicationVersion?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  metadata?: Resolver<ResolversTypes['JSON'], ParentType, ContextType>;
  queueName?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  service?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  workerGroup?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  workflowClassName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  workflowName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosWorkflowDefinitionConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosWorkflowDefinitionConnection'] = ResolversParentTypes['DbosWorkflowDefinitionConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['DbosWorkflowDefinitionEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosWorkflowDefinitionEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosWorkflowDefinitionEdge'] = ResolversParentTypes['DbosWorkflowDefinitionEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['DbosWorkflowDefinition'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosWorkflowEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosWorkflowEdge'] = ResolversParentTypes['DbosWorkflowEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['DbosWorkflow'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosWorkflowEventResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosWorkflowEvent'] = ResolversParentTypes['DbosWorkflowEvent']> = ResolversObject<{
  key?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  value?: Resolver<Maybe<ResolversTypes['JSON']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosWorkflowNotificationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosWorkflowNotification'] = ResolversParentTypes['DbosWorkflowNotification']> = ResolversObject<{
  consumed?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  message?: Resolver<Maybe<ResolversTypes['JSON']>, ParentType, ContextType>;
  topic?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosWorkflowStepResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosWorkflowStep'] = ResolversParentTypes['DbosWorkflowStep']> = ResolversObject<{
  childWorkflow?: Resolver<Maybe<ResolversTypes['DbosWorkflow']>, ParentType, ContextType>;
  completedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  error?: Resolver<Maybe<ResolversTypes['JSON']>, ParentType, ContextType>;
  functionId?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  output?: Resolver<Maybe<ResolversTypes['JSON']>, ParentType, ContextType>;
  startedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosWorkflowStepConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosWorkflowStepConnection'] = ResolversParentTypes['DbosWorkflowStepConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['DbosWorkflowStepEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosWorkflowStepEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosWorkflowStepEdge'] = ResolversParentTypes['DbosWorkflowStepEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['DbosWorkflowStep'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DbosWorkflowStreamResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['DbosWorkflowStream'] = ResolversParentTypes['DbosWorkflowStream']> = ResolversObject<{
  key?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  values?: Resolver<Array<ResolversTypes['JSON']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export interface DecimalScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['Decimal'], any> {
  name: 'Decimal';
}

export interface EmailScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['Email'], any> {
  name: 'Email';
}

export type GenericUserErrorResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['GenericUserError'] = ResolversParentTypes['GenericUserError']> = ResolversObject<{
  code?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  field?: Resolver<Maybe<Array<ResolversTypes['String']>>, ParentType, ContextType>;
  message?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export interface JsonScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['JSON'], any> {
  name: 'JSON';
}

export type LocaleCodeResolvers = EnumResolverSignature<{ ak?: any, am?: any, ar?: any, as?: any, az?: any, be?: any, bg?: any, bm?: any, bn?: any, bo?: any, br?: any, bs?: any, ca?: any, ce?: any, ckb?: any, cs?: any, cy?: any, da?: any, de?: any, dz?: any, ee?: any, el?: any, en?: any, eo?: any, es?: any, et?: any, eu?: any, fa?: any, ff?: any, fi?: any, fil?: any, fo?: any, fr?: any, fy?: any, ga?: any, gd?: any, gl?: any, gu?: any, gv?: any, ha?: any, he?: any, hi?: any, hr?: any, hu?: any, hy?: any, ia?: any, id?: any, ig?: any, ii?: any, is?: any, it?: any, ja?: any, jv?: any, ka?: any, ki?: any, kk?: any, kl?: any, km?: any, kn?: any, ko?: any, ks?: any, ku?: any, kw?: any, ky?: any, lb?: any, lg?: any, ln?: any, lo?: any, lt?: any, lu?: any, lv?: any, mg?: any, mi?: any, mk?: any, ml?: any, mn?: any, mr?: any, ms?: any, mt?: any, my?: any, nb?: any, nd?: any, ne?: any, nl?: any, nn?: any, no?: any, om?: any, or?: any, os?: any, pa?: any, pl?: any, ps?: any, pt_BR?: any, pt_PT?: any, qu?: any, rm?: any, rn?: any, ro?: any, ru?: any, rw?: any, sa?: any, sc?: any, sd?: any, se?: any, sg?: any, si?: any, sk?: any, sl?: any, sn?: any, so?: any, sq?: any, sr?: any, su?: any, sv?: any, sw?: any, ta?: any, te?: any, tg?: any, th?: any, ti?: any, tk?: any, to?: any, tr?: any, tt?: any, ug?: any, uk?: any, ur?: any, uz?: any, vi?: any, wo?: any, xh?: any, yi?: any, yo?: any, zh_CN?: any, zh_TW?: any, zu?: any }, ResolversTypes['LocaleCode']>;

export type MutationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Mutation'] = ResolversParentTypes['Mutation']> = ResolversObject<{
  workflowControlMutation?: Resolver<ResolversTypes['WorkflowControlMutation'], ParentType, ContextType>;
}>;

export type NodeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Node'] = ResolversParentTypes['Node']> = ResolversObject<{
  __resolveType: TypeResolveFn<'DbosApplication' | 'DbosExecutor' | 'DbosWorkflow', ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
}>;

export type PageInfoResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['PageInfo'] = ResolversParentTypes['PageInfo']> = ResolversObject<{
  endCursor?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  hasNextPage?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  hasPreviousPage?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  startCursor?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Project'] = ResolversParentTypes['Project']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['Project']>, { __typename: 'Project' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  dbosWorkflows?: Resolver<ResolversTypes['DbosWorkflowConnection'], ParentType, ContextType, Partial<ProjectDbosWorkflowsArgs>>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type QueryResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Query'] = ResolversParentTypes['Query']> = ResolversObject<{
  workflowControlQuery?: Resolver<ResolversTypes['WorkflowControlQuery'], ParentType, ContextType>;
}>;

export interface UrlScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['URL'], any> {
  name: 'URL';
}

export type UserErrorResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['UserError'] = ResolversParentTypes['UserError']> = ResolversObject<{
  __resolveType: TypeResolveFn<'GenericUserError', ParentType, ContextType>;
  code?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  field?: Resolver<Maybe<Array<ResolversTypes['String']>>, ParentType, ContextType>;
  message?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
}>;

export type WorkflowControlMutationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['WorkflowControlMutation'] = ResolversParentTypes['WorkflowControlMutation']> = ResolversObject<{
  executorRecover?: Resolver<ResolversTypes['DbosCommandPayload'], ParentType, ContextType, RequireFields<WorkflowControlMutationExecutorRecoverArgs, 'input'>>;
  workflowCancel?: Resolver<ResolversTypes['DbosCommandPayload'], ParentType, ContextType, RequireFields<WorkflowControlMutationWorkflowCancelArgs, 'input'>>;
  workflowFork?: Resolver<ResolversTypes['DbosCommandPayload'], ParentType, ContextType, RequireFields<WorkflowControlMutationWorkflowForkArgs, 'input'>>;
  workflowResume?: Resolver<ResolversTypes['DbosCommandPayload'], ParentType, ContextType, RequireFields<WorkflowControlMutationWorkflowResumeArgs, 'input'>>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type WorkflowControlQueryResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['WorkflowControlQuery'] = ResolversParentTypes['WorkflowControlQuery']> = ResolversObject<{
  application?: Resolver<Maybe<ResolversTypes['DbosApplication']>, ParentType, ContextType, RequireFields<WorkflowControlQueryApplicationArgs, 'id'>>;
  applications?: Resolver<ResolversTypes['DbosApplicationConnection'], ParentType, ContextType, Partial<WorkflowControlQueryApplicationsArgs>>;
  executor?: Resolver<Maybe<ResolversTypes['DbosExecutor']>, ParentType, ContextType, RequireFields<WorkflowControlQueryExecutorArgs, 'id'>>;
  workflow?: Resolver<Maybe<ResolversTypes['DbosWorkflow']>, ParentType, ContextType, RequireFields<WorkflowControlQueryWorkflowArgs, 'id'>>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type Resolvers<ContextType = ServiceContext> = ResolversObject<{
  BigInt?: GraphQLScalarType;
  DateTime?: GraphQLScalarType;
  DbosApplication?: DbosApplicationResolvers<ContextType>;
  DbosApplicationConnection?: DbosApplicationConnectionResolvers<ContextType>;
  DbosApplicationEdge?: DbosApplicationEdgeResolvers<ContextType>;
  DbosApplicationVersion?: DbosApplicationVersionResolvers<ContextType>;
  DbosCommandPayload?: DbosCommandPayloadResolvers<ContextType>;
  DbosExecutor?: DbosExecutorResolvers<ContextType>;
  DbosExecutorConnection?: DbosExecutorConnectionResolvers<ContextType>;
  DbosExecutorEdge?: DbosExecutorEdgeResolvers<ContextType>;
  DbosMetric?: DbosMetricResolvers<ContextType>;
  DbosQueue?: DbosQueueResolvers<ContextType>;
  DbosQueueRateLimit?: DbosQueueRateLimitResolvers<ContextType>;
  DbosSchedule?: DbosScheduleResolvers<ContextType>;
  DbosStepAggregate?: DbosStepAggregateResolvers<ContextType>;
  DbosWorkflow?: DbosWorkflowResolvers<ContextType>;
  DbosWorkflowAggregate?: DbosWorkflowAggregateResolvers<ContextType>;
  DbosWorkflowConnection?: DbosWorkflowConnectionResolvers<ContextType>;
  DbosWorkflowDefinition?: DbosWorkflowDefinitionResolvers<ContextType>;
  DbosWorkflowDefinitionConnection?: DbosWorkflowDefinitionConnectionResolvers<ContextType>;
  DbosWorkflowDefinitionEdge?: DbosWorkflowDefinitionEdgeResolvers<ContextType>;
  DbosWorkflowEdge?: DbosWorkflowEdgeResolvers<ContextType>;
  DbosWorkflowEvent?: DbosWorkflowEventResolvers<ContextType>;
  DbosWorkflowNotification?: DbosWorkflowNotificationResolvers<ContextType>;
  DbosWorkflowStep?: DbosWorkflowStepResolvers<ContextType>;
  DbosWorkflowStepConnection?: DbosWorkflowStepConnectionResolvers<ContextType>;
  DbosWorkflowStepEdge?: DbosWorkflowStepEdgeResolvers<ContextType>;
  DbosWorkflowStream?: DbosWorkflowStreamResolvers<ContextType>;
  Decimal?: GraphQLScalarType;
  Email?: GraphQLScalarType;
  GenericUserError?: GenericUserErrorResolvers<ContextType>;
  JSON?: GraphQLScalarType;
  LocaleCode?: LocaleCodeResolvers;
  Mutation?: MutationResolvers<ContextType>;
  Node?: NodeResolvers<ContextType>;
  PageInfo?: PageInfoResolvers<ContextType>;
  Project?: ProjectResolvers<ContextType>;
  Query?: QueryResolvers<ContextType>;
  URL?: GraphQLScalarType;
  UserError?: UserErrorResolvers<ContextType>;
  WorkflowControlMutation?: WorkflowControlMutationResolvers<ContextType>;
  WorkflowControlQuery?: WorkflowControlQueryResolvers<ContextType>;
}>;

