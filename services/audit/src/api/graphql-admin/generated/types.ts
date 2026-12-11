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
export type Omit<T, K extends keyof T> = Pick<T, Exclude<keyof T, K>>;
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

export enum AuditAction {
  Create = 'CREATE',
  Delete = 'DELETE',
  Update = 'UPDATE'
}

export type AuditActivityConnection = {
  __typename?: 'AuditActivityConnection';
  edges: Array<AuditActivityEdge>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export type AuditActivityEdge = {
  __typename?: 'AuditActivityEdge';
  cursor: Scalars['String']['output'];
  node: AuditActivityItem;
};

export type AuditActivityItem = AuditComment | AuditEntry;

export type AuditActor = {
  __typename?: 'AuditActor';
  id: Maybe<Scalars['ID']['output']>;
  type: AuditActorType;
  user: Maybe<User>;
};

export enum AuditActorType {
  Service = 'SERVICE',
  System = 'SYSTEM',
  User = 'USER'
}

export type AuditChange = {
  __typename?: 'AuditChange';
  after: Maybe<AuditValue>;
  before: Maybe<AuditValue>;
  kind: AuditChangeKind;
  path: Scalars['String']['output'];
};

export enum AuditChangeKind {
  Add = 'ADD',
  Move = 'MOVE',
  Remove = 'REMOVE',
  Set = 'SET'
}

/** The fact that an atomic group was applied; time and order are independent of event publication. */
export type AuditCommandApplication = {
  __typename?: 'AuditCommandApplication';
  applicationSequence: Scalars['String']['output'];
  appliedAt: Scalars['DateTime']['output'];
  groupId: Scalars['String']['output'];
  positions: Array<Scalars['Int']['output']>;
  subject: AuditTarget;
};

export type AuditComment = Node & {
  __typename?: 'AuditComment';
  author: AuditActor;
  createdAt: Scalars['DateTime']['output'];
  entity: AuditTarget;
  id: Scalars['ID']['output'];
  message: Scalars['String']['output'];
};

export type AuditCommentCreateInput = {
  entityId: Scalars['ID']['input'];
  message: Scalars['String']['input'];
};

export type AuditCommentCreatePayload = {
  __typename?: 'AuditCommentCreatePayload';
  comment: Maybe<AuditComment>;
  userErrors: Array<GenericUserError>;
};

export type AuditEntry = Node & {
  __typename?: 'AuditEntry';
  action: AuditAction;
  actor: AuditActor;
  aggregate: AuditTarget;
  applications: Array<AuditCommandApplication>;
  command: Scalars['String']['output'];
  eventId: Scalars['String']['output'];
  eventType: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  occurredAt: Scalars['DateTime']['output'];
  operations: Array<AuditOperation>;
  payload: Scalars['JSON']['output'];
  recordedAt: Scalars['DateTime']['output'];
  sequence: Scalars['Int']['output'];
  source: AuditSource;
};

export type AuditEntryConnection = {
  __typename?: 'AuditEntryConnection';
  edges: Array<AuditEntryEdge>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export type AuditEntryEdge = {
  __typename?: 'AuditEntryEdge';
  cursor: Scalars['String']['output'];
  node: AuditEntry;
};

export type AuditEntryWhereInput = {
  actions?: InputMaybe<Array<AuditAction>>;
  actorId?: InputMaybe<Scalars['ID']['input']>;
  aggregateId?: InputMaybe<Scalars['ID']['input']>;
  commands?: InputMaybe<Array<Scalars['String']['input']>>;
  occurredFrom?: InputMaybe<Scalars['DateTime']['input']>;
  occurredTo?: InputMaybe<Scalars['DateTime']['input']>;
  targetId?: InputMaybe<Scalars['ID']['input']>;
};

export type AuditMutation = {
  __typename?: 'AuditMutation';
  commentCreate: AuditCommentCreatePayload;
};


export type AuditMutationCommentCreateArgs = {
  input: AuditCommentCreateInput;
};

export type AuditOperation = {
  __typename?: 'AuditOperation';
  action: AuditOperationAction;
  changes: Array<AuditChange>;
  position: Scalars['Int']['output'];
  target: Maybe<AuditTarget>;
  type: Scalars['String']['output'];
};

export enum AuditOperationAction {
  Create = 'CREATE',
  Delete = 'DELETE',
  Link = 'LINK',
  Move = 'MOVE',
  Unlink = 'UNLINK',
  Update = 'UPDATE'
}

/** Project-scoped access to the audit trail and administrative activity. */
export type AuditQuery = {
  __typename?: 'AuditQuery';
  activityLog: AuditActivityConnection;
  auditEntries: AuditEntryConnection;
  auditEntry: Maybe<AuditEntry>;
  timeline: AuditEntryConnection;
};


/** Project-scoped access to the audit trail and administrative activity. */
export type AuditQueryActivityLogArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  entityId: Scalars['ID']['input'];
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
};


/** Project-scoped access to the audit trail and administrative activity. */
export type AuditQueryAuditEntriesArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  where?: InputMaybe<AuditEntryWhereInput>;
};


/** Project-scoped access to the audit trail and administrative activity. */
export type AuditQueryAuditEntryArgs = {
  id: Scalars['ID']['input'];
};


/** Project-scoped access to the audit trail and administrative activity. */
export type AuditQueryTimelineArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  targetId: Scalars['ID']['input'];
};

export type AuditSource = {
  __typename?: 'AuditSource';
  correlationId: Scalars['String']['output'];
  service: Scalars['String']['output'];
  workflowId: Maybe<Scalars['String']['output']>;
};

export type AuditTarget = {
  __typename?: 'AuditTarget';
  id: Scalars['ID']['output'];
  type: Scalars['String']['output'];
};

export type AuditValue = {
  __typename?: 'AuditValue';
  state: AuditValueState;
  value: Maybe<Scalars['JSON']['output']>;
};

export enum AuditValueState {
  Masked = 'MASKED',
  Omitted = 'OMITTED',
  Visible = 'VISIBLE'
}

export type GenericUserError = UserError & {
  __typename?: 'GenericUserError';
  code: Maybe<Scalars['String']['output']>;
  field: Maybe<Array<Scalars['String']['output']>>;
  message: Scalars['String']['output'];
};

export { LocaleCode };

export type Mutation = {
  __typename?: 'Mutation';
  auditMutation: AuditMutation;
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
  auditQuery: AuditQuery;
};

export type User = {
  __typename?: 'User';
  id: Scalars['ID']['output'];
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

/** Mapping of union types */
export type ResolversUnionTypes<_RefType extends Record<string, unknown>> = ResolversObject<{
  AuditActivityItem: ( AuditComment ) | ( AuditEntry );
}>;

/** Mapping of interface types */
export type ResolversInterfaceTypes<_RefType extends Record<string, unknown>> = ResolversObject<{
  Node: ( AuditComment ) | ( AuditEntry );
  UserError: ( GenericUserError );
}>;

/** Mapping between all available schema types and the resolvers types */
export type ResolversTypes = ResolversObject<{
  AuditAction: AuditAction;
  AuditActivityConnection: ResolverTypeWrapper<Omit<AuditActivityConnection, 'edges'> & { edges: Array<ResolversTypes['AuditActivityEdge']> }>;
  Int: ResolverTypeWrapper<Scalars['Int']['output']>;
  AuditActivityEdge: ResolverTypeWrapper<Omit<AuditActivityEdge, 'node'> & { node: ResolversTypes['AuditActivityItem'] }>;
  String: ResolverTypeWrapper<Scalars['String']['output']>;
  AuditActivityItem: ResolverTypeWrapper<ResolversUnionTypes<ResolversTypes>['AuditActivityItem']>;
  AuditActor: ResolverTypeWrapper<AuditActor>;
  ID: ResolverTypeWrapper<Scalars['ID']['output']>;
  AuditActorType: AuditActorType;
  AuditChange: ResolverTypeWrapper<AuditChange>;
  AuditChangeKind: AuditChangeKind;
  AuditCommandApplication: ResolverTypeWrapper<AuditCommandApplication>;
  AuditComment: ResolverTypeWrapper<AuditComment>;
  AuditCommentCreateInput: AuditCommentCreateInput;
  AuditCommentCreatePayload: ResolverTypeWrapper<AuditCommentCreatePayload>;
  AuditEntry: ResolverTypeWrapper<AuditEntry>;
  AuditEntryConnection: ResolverTypeWrapper<AuditEntryConnection>;
  AuditEntryEdge: ResolverTypeWrapper<AuditEntryEdge>;
  AuditEntryWhereInput: AuditEntryWhereInput;
  AuditMutation: ResolverTypeWrapper<AuditMutation>;
  AuditOperation: ResolverTypeWrapper<AuditOperation>;
  AuditOperationAction: AuditOperationAction;
  AuditQuery: ResolverTypeWrapper<Omit<AuditQuery, 'activityLog'> & { activityLog: ResolversTypes['AuditActivityConnection'] }>;
  AuditSource: ResolverTypeWrapper<AuditSource>;
  AuditTarget: ResolverTypeWrapper<AuditTarget>;
  AuditValue: ResolverTypeWrapper<AuditValue>;
  AuditValueState: AuditValueState;
  BigInt: ResolverTypeWrapper<Scalars['BigInt']['output']>;
  DateTime: ResolverTypeWrapper<Scalars['DateTime']['output']>;
  Decimal: ResolverTypeWrapper<Scalars['Decimal']['output']>;
  Email: ResolverTypeWrapper<Scalars['Email']['output']>;
  GenericUserError: ResolverTypeWrapper<GenericUserError>;
  JSON: ResolverTypeWrapper<Scalars['JSON']['output']>;
  LocaleCode: LocaleCode;
  Mutation: ResolverTypeWrapper<{}>;
  Node: ResolverTypeWrapper<ResolversInterfaceTypes<ResolversTypes>['Node']>;
  PageInfo: ResolverTypeWrapper<PageInfo>;
  Boolean: ResolverTypeWrapper<Scalars['Boolean']['output']>;
  Query: ResolverTypeWrapper<{}>;
  URL: ResolverTypeWrapper<Scalars['URL']['output']>;
  User: ResolverTypeWrapper<User>;
  UserError: ResolverTypeWrapper<ResolversInterfaceTypes<ResolversTypes>['UserError']>;
}>;

/** Mapping between all available schema types and the resolvers parents */
export type ResolversParentTypes = ResolversObject<{
  AuditActivityConnection: Omit<AuditActivityConnection, 'edges'> & { edges: Array<ResolversParentTypes['AuditActivityEdge']> };
  Int: Scalars['Int']['output'];
  AuditActivityEdge: Omit<AuditActivityEdge, 'node'> & { node: ResolversParentTypes['AuditActivityItem'] };
  String: Scalars['String']['output'];
  AuditActivityItem: ResolversUnionTypes<ResolversParentTypes>['AuditActivityItem'];
  AuditActor: AuditActor;
  ID: Scalars['ID']['output'];
  AuditChange: AuditChange;
  AuditCommandApplication: AuditCommandApplication;
  AuditComment: AuditComment;
  AuditCommentCreateInput: AuditCommentCreateInput;
  AuditCommentCreatePayload: AuditCommentCreatePayload;
  AuditEntry: AuditEntry;
  AuditEntryConnection: AuditEntryConnection;
  AuditEntryEdge: AuditEntryEdge;
  AuditEntryWhereInput: AuditEntryWhereInput;
  AuditMutation: AuditMutation;
  AuditOperation: AuditOperation;
  AuditQuery: Omit<AuditQuery, 'activityLog'> & { activityLog: ResolversParentTypes['AuditActivityConnection'] };
  AuditSource: AuditSource;
  AuditTarget: AuditTarget;
  AuditValue: AuditValue;
  BigInt: Scalars['BigInt']['output'];
  DateTime: Scalars['DateTime']['output'];
  Decimal: Scalars['Decimal']['output'];
  Email: Scalars['Email']['output'];
  GenericUserError: GenericUserError;
  JSON: Scalars['JSON']['output'];
  Mutation: {};
  Node: ResolversInterfaceTypes<ResolversParentTypes>['Node'];
  PageInfo: PageInfo;
  Boolean: Scalars['Boolean']['output'];
  Query: {};
  URL: Scalars['URL']['output'];
  User: User;
  UserError: ResolversInterfaceTypes<ResolversParentTypes>['UserError'];
}>;

export type AuditActivityConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuditActivityConnection'] = ResolversParentTypes['AuditActivityConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['AuditActivityEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AuditActivityEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuditActivityEdge'] = ResolversParentTypes['AuditActivityEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['AuditActivityItem'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AuditActivityItemResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuditActivityItem'] = ResolversParentTypes['AuditActivityItem']> = ResolversObject<{
  __resolveType: TypeResolveFn<'AuditComment' | 'AuditEntry', ParentType, ContextType>;
}>;

export type AuditActorResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuditActor'] = ResolversParentTypes['AuditActor']> = ResolversObject<{
  id?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  type?: Resolver<ResolversTypes['AuditActorType'], ParentType, ContextType>;
  user?: Resolver<Maybe<ResolversTypes['User']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AuditChangeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuditChange'] = ResolversParentTypes['AuditChange']> = ResolversObject<{
  after?: Resolver<Maybe<ResolversTypes['AuditValue']>, ParentType, ContextType>;
  before?: Resolver<Maybe<ResolversTypes['AuditValue']>, ParentType, ContextType>;
  kind?: Resolver<ResolversTypes['AuditChangeKind'], ParentType, ContextType>;
  path?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AuditCommandApplicationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuditCommandApplication'] = ResolversParentTypes['AuditCommandApplication']> = ResolversObject<{
  applicationSequence?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  appliedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  groupId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  positions?: Resolver<Array<ResolversTypes['Int']>, ParentType, ContextType>;
  subject?: Resolver<ResolversTypes['AuditTarget'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AuditCommentResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuditComment'] = ResolversParentTypes['AuditComment']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['AuditComment']>, { __typename: 'AuditComment' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  author?: Resolver<ResolversTypes['AuditActor'], ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  entity?: Resolver<ResolversTypes['AuditTarget'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  message?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AuditCommentCreatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuditCommentCreatePayload'] = ResolversParentTypes['AuditCommentCreatePayload']> = ResolversObject<{
  comment?: Resolver<Maybe<ResolversTypes['AuditComment']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AuditEntryResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuditEntry'] = ResolversParentTypes['AuditEntry']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['AuditEntry']>, { __typename: 'AuditEntry' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  action?: Resolver<ResolversTypes['AuditAction'], ParentType, ContextType>;
  actor?: Resolver<ResolversTypes['AuditActor'], ParentType, ContextType>;
  aggregate?: Resolver<ResolversTypes['AuditTarget'], ParentType, ContextType>;
  applications?: Resolver<Array<ResolversTypes['AuditCommandApplication']>, ParentType, ContextType>;
  command?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  eventId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  eventType?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  occurredAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  operations?: Resolver<Array<ResolversTypes['AuditOperation']>, ParentType, ContextType>;
  payload?: Resolver<ResolversTypes['JSON'], ParentType, ContextType>;
  recordedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  sequence?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  source?: Resolver<ResolversTypes['AuditSource'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AuditEntryConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuditEntryConnection'] = ResolversParentTypes['AuditEntryConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['AuditEntryEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AuditEntryEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuditEntryEdge'] = ResolversParentTypes['AuditEntryEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['AuditEntry'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AuditMutationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuditMutation'] = ResolversParentTypes['AuditMutation']> = ResolversObject<{
  commentCreate?: Resolver<ResolversTypes['AuditCommentCreatePayload'], ParentType, ContextType, RequireFields<AuditMutationCommentCreateArgs, 'input'>>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AuditOperationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuditOperation'] = ResolversParentTypes['AuditOperation']> = ResolversObject<{
  action?: Resolver<ResolversTypes['AuditOperationAction'], ParentType, ContextType>;
  changes?: Resolver<Array<ResolversTypes['AuditChange']>, ParentType, ContextType>;
  position?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  target?: Resolver<Maybe<ResolversTypes['AuditTarget']>, ParentType, ContextType>;
  type?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AuditQueryResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuditQuery'] = ResolversParentTypes['AuditQuery']> = ResolversObject<{
  activityLog?: Resolver<ResolversTypes['AuditActivityConnection'], ParentType, ContextType, RequireFields<AuditQueryActivityLogArgs, 'entityId'>>;
  auditEntries?: Resolver<ResolversTypes['AuditEntryConnection'], ParentType, ContextType, Partial<AuditQueryAuditEntriesArgs>>;
  auditEntry?: Resolver<Maybe<ResolversTypes['AuditEntry']>, ParentType, ContextType, RequireFields<AuditQueryAuditEntryArgs, 'id'>>;
  timeline?: Resolver<ResolversTypes['AuditEntryConnection'], ParentType, ContextType, RequireFields<AuditQueryTimelineArgs, 'targetId'>>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AuditSourceResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuditSource'] = ResolversParentTypes['AuditSource']> = ResolversObject<{
  correlationId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  service?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  workflowId?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AuditTargetResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuditTarget'] = ResolversParentTypes['AuditTarget']> = ResolversObject<{
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  type?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type AuditValueResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['AuditValue'] = ResolversParentTypes['AuditValue']> = ResolversObject<{
  state?: Resolver<ResolversTypes['AuditValueState'], ParentType, ContextType>;
  value?: Resolver<Maybe<ResolversTypes['JSON']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export interface BigIntScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['BigInt'], any> {
  name: 'BigInt';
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
  auditMutation?: Resolver<ResolversTypes['AuditMutation'], ParentType, ContextType>;
}>;

export type NodeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Node'] = ResolversParentTypes['Node']> = ResolversObject<{
  __resolveType: TypeResolveFn<'AuditComment' | 'AuditEntry', ParentType, ContextType>;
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
  auditQuery?: Resolver<ResolversTypes['AuditQuery'], ParentType, ContextType>;
}>;

export interface UrlScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['URL'], any> {
  name: 'URL';
}

export type UserResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['User'] = ResolversParentTypes['User']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['User']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type UserErrorResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['UserError'] = ResolversParentTypes['UserError']> = ResolversObject<{
  __resolveType: TypeResolveFn<'GenericUserError', ParentType, ContextType>;
  code?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  field?: Resolver<Maybe<Array<ResolversTypes['String']>>, ParentType, ContextType>;
  message?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
}>;

export type Resolvers<ContextType = ServiceContext> = ResolversObject<{
  AuditActivityConnection?: AuditActivityConnectionResolvers<ContextType>;
  AuditActivityEdge?: AuditActivityEdgeResolvers<ContextType>;
  AuditActivityItem?: AuditActivityItemResolvers<ContextType>;
  AuditActor?: AuditActorResolvers<ContextType>;
  AuditChange?: AuditChangeResolvers<ContextType>;
  AuditCommandApplication?: AuditCommandApplicationResolvers<ContextType>;
  AuditComment?: AuditCommentResolvers<ContextType>;
  AuditCommentCreatePayload?: AuditCommentCreatePayloadResolvers<ContextType>;
  AuditEntry?: AuditEntryResolvers<ContextType>;
  AuditEntryConnection?: AuditEntryConnectionResolvers<ContextType>;
  AuditEntryEdge?: AuditEntryEdgeResolvers<ContextType>;
  AuditMutation?: AuditMutationResolvers<ContextType>;
  AuditOperation?: AuditOperationResolvers<ContextType>;
  AuditQuery?: AuditQueryResolvers<ContextType>;
  AuditSource?: AuditSourceResolvers<ContextType>;
  AuditTarget?: AuditTargetResolvers<ContextType>;
  AuditValue?: AuditValueResolvers<ContextType>;
  BigInt?: GraphQLScalarType;
  DateTime?: GraphQLScalarType;
  Decimal?: GraphQLScalarType;
  Email?: GraphQLScalarType;
  GenericUserError?: GenericUserErrorResolvers<ContextType>;
  JSON?: GraphQLScalarType;
  LocaleCode?: LocaleCodeResolvers;
  Mutation?: MutationResolvers<ContextType>;
  Node?: NodeResolvers<ContextType>;
  PageInfo?: PageInfoResolvers<ContextType>;
  Query?: QueryResolvers<ContextType>;
  URL?: GraphQLScalarType;
  User?: UserResolvers<ContextType>;
  UserError?: UserErrorResolvers<ContextType>;
}>;

