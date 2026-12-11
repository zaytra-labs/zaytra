import { LocaleCode } from '@zaytra/reference-data';
import type { GraphQLResolveInfo, GraphQLScalarType, GraphQLScalarTypeConfig } from 'graphql';
import type { AppGraphQLHandlerContext } from '@zaytra/app-sdk';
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

export type GenericUserError = UserError & {
  __typename?: 'GenericUserError';
  code: Maybe<Scalars['String']['output']>;
  field: Maybe<Array<Scalars['String']['output']>>;
  message: Scalars['String']['output'];
};

export { LocaleCode };

export type Mutation = {
  __typename?: 'Mutation';
  smtpAppMutation: SmtpAppMutation;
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
  smtpAppQuery: SmtpAppQuery;
};

export type SmtpAppMutation = {
  __typename?: 'SmtpAppMutation';
  smtpConfigurationCreate: SmtpConfigurationCreatePayload;
  smtpConfigurationDelete: SmtpConfigurationDeletePayload;
  smtpConfigurationUpdate: SmtpConfigurationUpdatePayload;
};


export type SmtpAppMutationSmtpConfigurationCreateArgs = {
  input: SmtpConfigurationCreateInput;
};


export type SmtpAppMutationSmtpConfigurationDeleteArgs = {
  smtpConfigurationId: Scalars['ID']['input'];
};


export type SmtpAppMutationSmtpConfigurationUpdateArgs = {
  operations: SmtpConfigurationUpdateInput;
  smtpConfigurationId: Scalars['ID']['input'];
};

export type SmtpAppQuery = {
  __typename?: 'SmtpAppQuery';
  smtpConfiguration: Maybe<SmtpConfiguration>;
  smtpConfigurations: SmtpConfigurationConnection;
  smtpProviderPresets: Array<SmtpProviderPreset>;
};


export type SmtpAppQuerySmtpConfigurationArgs = {
  id: Scalars['ID']['input'];
};


export type SmtpAppQuerySmtpConfigurationsArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
};

export type SmtpConfiguration = Node & {
  __typename?: 'SmtpConfiguration';
  createdAt: Scalars['DateTime']['output'];
  displayName: Scalars['String']['output'];
  hasPassword: Scalars['Boolean']['output'];
  host: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  port: Scalars['Int']['output'];
  provider: SmtpConfigurationProvider;
  security: SmtpConfigurationSecurity;
  status: SmtpConfigurationStatus;
  updatedAt: Scalars['DateTime']['output'];
  username: Maybe<Scalars['String']['output']>;
};

export type SmtpConfigurationConnection = {
  __typename?: 'SmtpConfigurationConnection';
  edges: Array<SmtpConfigurationEdge>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export type SmtpConfigurationCreateInput = {
  displayName: Scalars['String']['input'];
  host: Scalars['String']['input'];
  password?: InputMaybe<Scalars['String']['input']>;
  port: Scalars['Int']['input'];
  provider: SmtpConfigurationProvider;
  security: SmtpConfigurationSecurity;
  username?: InputMaybe<Scalars['String']['input']>;
};

export type SmtpConfigurationCreatePayload = {
  __typename?: 'SmtpConfigurationCreatePayload';
  smtpConfiguration: Maybe<SmtpConfiguration>;
  userErrors: Array<GenericUserError>;
};

export type SmtpConfigurationDeletePayload = {
  __typename?: 'SmtpConfigurationDeletePayload';
  deletedSmtpConfigurationId: Maybe<Scalars['ID']['output']>;
  userErrors: Array<GenericUserError>;
};

export type SmtpConfigurationEdge = {
  __typename?: 'SmtpConfigurationEdge';
  cursor: Scalars['String']['output'];
  node: SmtpConfiguration;
};

export type SmtpConfigurationFieldsInput = {
  displayName?: InputMaybe<Scalars['String']['input']>;
  host?: InputMaybe<Scalars['String']['input']>;
  /**
   * Omit to retain the current password or provide a value to replace it.
   * Clear the username to remove credentials from the connection.
   */
  password?: InputMaybe<Scalars['String']['input']>;
  port?: InputMaybe<Scalars['Int']['input']>;
  provider?: InputMaybe<SmtpConfigurationProvider>;
  security?: InputMaybe<SmtpConfigurationSecurity>;
  username?: InputMaybe<Scalars['String']['input']>;
};

export enum SmtpConfigurationLifecycleAction {
  Activate = 'ACTIVATE'
}

export type SmtpConfigurationLifecycleOperationInput = {
  action: SmtpConfigurationLifecycleAction;
};

export type SmtpConfigurationOperationResult = {
  __typename?: 'SmtpConfigurationOperationResult';
  applied: Scalars['Boolean']['output'];
  entityId: Maybe<Scalars['ID']['output']>;
  errors: Array<GenericUserError>;
  type: SmtpConfigurationOperationType;
};

export enum SmtpConfigurationOperationType {
  Fields = 'FIELDS',
  Lifecycle = 'LIFECYCLE'
}

export enum SmtpConfigurationProvider {
  Custom = 'CUSTOM',
  GoogleWorkspace = 'GOOGLE_WORKSPACE',
  MailchimpTransactional = 'MAILCHIMP_TRANSACTIONAL',
  Sendgrid = 'SENDGRID'
}

export enum SmtpConfigurationSecurity {
  None = 'NONE',
  Starttls = 'STARTTLS',
  Tls = 'TLS'
}

export enum SmtpConfigurationStatus {
  Active = 'ACTIVE',
  Disconnected = 'DISCONNECTED',
  Inactive = 'INACTIVE'
}

export type SmtpConfigurationUpdateInput = {
  fields?: InputMaybe<SmtpConfigurationFieldsInput>;
  lifecycle?: InputMaybe<SmtpConfigurationLifecycleOperationInput>;
};

export type SmtpConfigurationUpdatePayload = {
  __typename?: 'SmtpConfigurationUpdatePayload';
  operationResults: Array<SmtpConfigurationOperationResult>;
  smtpConfiguration: Maybe<SmtpConfiguration>;
  userErrors: Array<GenericUserError>;
};

export type SmtpProviderPreset = {
  __typename?: 'SmtpProviderPreset';
  host: Maybe<Scalars['String']['output']>;
  label: Scalars['String']['output'];
  port: Scalars['Int']['output'];
  provider: SmtpConfigurationProvider;
  security: SmtpConfigurationSecurity;
  username: Maybe<Scalars['String']['output']>;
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
  Node: ( SmtpConfiguration );
  UserError: ( GenericUserError );
}>;

/** Mapping between all available schema types and the resolvers types */
export type ResolversTypes = ResolversObject<{
  BigInt: ResolverTypeWrapper<Scalars['BigInt']['output']>;
  DateTime: ResolverTypeWrapper<Scalars['DateTime']['output']>;
  Decimal: ResolverTypeWrapper<Scalars['Decimal']['output']>;
  Email: ResolverTypeWrapper<Scalars['Email']['output']>;
  GenericUserError: ResolverTypeWrapper<GenericUserError>;
  String: ResolverTypeWrapper<Scalars['String']['output']>;
  JSON: ResolverTypeWrapper<Scalars['JSON']['output']>;
  LocaleCode: LocaleCode;
  Mutation: ResolverTypeWrapper<{}>;
  Node: ResolverTypeWrapper<ResolversInterfaceTypes<ResolversTypes>['Node']>;
  ID: ResolverTypeWrapper<Scalars['ID']['output']>;
  PageInfo: ResolverTypeWrapper<PageInfo>;
  Boolean: ResolverTypeWrapper<Scalars['Boolean']['output']>;
  Query: ResolverTypeWrapper<{}>;
  SmtpAppMutation: ResolverTypeWrapper<SmtpAppMutation>;
  SmtpAppQuery: ResolverTypeWrapper<SmtpAppQuery>;
  Int: ResolverTypeWrapper<Scalars['Int']['output']>;
  SmtpConfiguration: ResolverTypeWrapper<SmtpConfiguration>;
  SmtpConfigurationConnection: ResolverTypeWrapper<SmtpConfigurationConnection>;
  SmtpConfigurationCreateInput: SmtpConfigurationCreateInput;
  SmtpConfigurationCreatePayload: ResolverTypeWrapper<SmtpConfigurationCreatePayload>;
  SmtpConfigurationDeletePayload: ResolverTypeWrapper<SmtpConfigurationDeletePayload>;
  SmtpConfigurationEdge: ResolverTypeWrapper<SmtpConfigurationEdge>;
  SmtpConfigurationFieldsInput: SmtpConfigurationFieldsInput;
  SmtpConfigurationLifecycleAction: SmtpConfigurationLifecycleAction;
  SmtpConfigurationLifecycleOperationInput: SmtpConfigurationLifecycleOperationInput;
  SmtpConfigurationOperationResult: ResolverTypeWrapper<SmtpConfigurationOperationResult>;
  SmtpConfigurationOperationType: SmtpConfigurationOperationType;
  SmtpConfigurationProvider: SmtpConfigurationProvider;
  SmtpConfigurationSecurity: SmtpConfigurationSecurity;
  SmtpConfigurationStatus: SmtpConfigurationStatus;
  SmtpConfigurationUpdateInput: SmtpConfigurationUpdateInput;
  SmtpConfigurationUpdatePayload: ResolverTypeWrapper<SmtpConfigurationUpdatePayload>;
  SmtpProviderPreset: ResolverTypeWrapper<SmtpProviderPreset>;
  URL: ResolverTypeWrapper<Scalars['URL']['output']>;
  UserError: ResolverTypeWrapper<ResolversInterfaceTypes<ResolversTypes>['UserError']>;
}>;

/** Mapping between all available schema types and the resolvers parents */
export type ResolversParentTypes = ResolversObject<{
  BigInt: Scalars['BigInt']['output'];
  DateTime: Scalars['DateTime']['output'];
  Decimal: Scalars['Decimal']['output'];
  Email: Scalars['Email']['output'];
  GenericUserError: GenericUserError;
  String: Scalars['String']['output'];
  JSON: Scalars['JSON']['output'];
  Mutation: {};
  Node: ResolversInterfaceTypes<ResolversParentTypes>['Node'];
  ID: Scalars['ID']['output'];
  PageInfo: PageInfo;
  Boolean: Scalars['Boolean']['output'];
  Query: {};
  SmtpAppMutation: SmtpAppMutation;
  SmtpAppQuery: SmtpAppQuery;
  Int: Scalars['Int']['output'];
  SmtpConfiguration: SmtpConfiguration;
  SmtpConfigurationConnection: SmtpConfigurationConnection;
  SmtpConfigurationCreateInput: SmtpConfigurationCreateInput;
  SmtpConfigurationCreatePayload: SmtpConfigurationCreatePayload;
  SmtpConfigurationDeletePayload: SmtpConfigurationDeletePayload;
  SmtpConfigurationEdge: SmtpConfigurationEdge;
  SmtpConfigurationFieldsInput: SmtpConfigurationFieldsInput;
  SmtpConfigurationLifecycleOperationInput: SmtpConfigurationLifecycleOperationInput;
  SmtpConfigurationOperationResult: SmtpConfigurationOperationResult;
  SmtpConfigurationUpdateInput: SmtpConfigurationUpdateInput;
  SmtpConfigurationUpdatePayload: SmtpConfigurationUpdatePayload;
  SmtpProviderPreset: SmtpProviderPreset;
  URL: Scalars['URL']['output'];
  UserError: ResolversInterfaceTypes<ResolversParentTypes>['UserError'];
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

export type GenericUserErrorResolvers<ContextType = AppGraphQLHandlerContext, ParentType extends ResolversParentTypes['GenericUserError'] = ResolversParentTypes['GenericUserError']> = ResolversObject<{
  code?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  field?: Resolver<Maybe<Array<ResolversTypes['String']>>, ParentType, ContextType>;
  message?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export interface JsonScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['JSON'], any> {
  name: 'JSON';
}

export type LocaleCodeResolvers = EnumResolverSignature<{ ak?: any, am?: any, ar?: any, as?: any, az?: any, be?: any, bg?: any, bm?: any, bn?: any, bo?: any, br?: any, bs?: any, ca?: any, ce?: any, ckb?: any, cs?: any, cy?: any, da?: any, de?: any, dz?: any, ee?: any, el?: any, en?: any, eo?: any, es?: any, et?: any, eu?: any, fa?: any, ff?: any, fi?: any, fil?: any, fo?: any, fr?: any, fy?: any, ga?: any, gd?: any, gl?: any, gu?: any, gv?: any, ha?: any, he?: any, hi?: any, hr?: any, hu?: any, hy?: any, ia?: any, id?: any, ig?: any, ii?: any, is?: any, it?: any, ja?: any, jv?: any, ka?: any, ki?: any, kk?: any, kl?: any, km?: any, kn?: any, ko?: any, ks?: any, ku?: any, kw?: any, ky?: any, lb?: any, lg?: any, ln?: any, lo?: any, lt?: any, lu?: any, lv?: any, mg?: any, mi?: any, mk?: any, ml?: any, mn?: any, mr?: any, ms?: any, mt?: any, my?: any, nb?: any, nd?: any, ne?: any, nl?: any, nn?: any, no?: any, om?: any, or?: any, os?: any, pa?: any, pl?: any, ps?: any, pt_BR?: any, pt_PT?: any, qu?: any, rm?: any, rn?: any, ro?: any, ru?: any, rw?: any, sa?: any, sc?: any, sd?: any, se?: any, sg?: any, si?: any, sk?: any, sl?: any, sn?: any, so?: any, sq?: any, sr?: any, su?: any, sv?: any, sw?: any, ta?: any, te?: any, tg?: any, th?: any, ti?: any, tk?: any, to?: any, tr?: any, tt?: any, ug?: any, uk?: any, ur?: any, uz?: any, vi?: any, wo?: any, xh?: any, yi?: any, yo?: any, zh_CN?: any, zh_TW?: any, zu?: any }, ResolversTypes['LocaleCode']>;

export type MutationResolvers<ContextType = AppGraphQLHandlerContext, ParentType extends ResolversParentTypes['Mutation'] = ResolversParentTypes['Mutation']> = ResolversObject<{
  smtpAppMutation?: Resolver<ResolversTypes['SmtpAppMutation'], ParentType, ContextType>;
}>;

export type NodeResolvers<ContextType = AppGraphQLHandlerContext, ParentType extends ResolversParentTypes['Node'] = ResolversParentTypes['Node']> = ResolversObject<{
  __resolveType: TypeResolveFn<'SmtpConfiguration', ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
}>;

export type PageInfoResolvers<ContextType = AppGraphQLHandlerContext, ParentType extends ResolversParentTypes['PageInfo'] = ResolversParentTypes['PageInfo']> = ResolversObject<{
  endCursor?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  hasNextPage?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  hasPreviousPage?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  startCursor?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type QueryResolvers<ContextType = AppGraphQLHandlerContext, ParentType extends ResolversParentTypes['Query'] = ResolversParentTypes['Query']> = ResolversObject<{
  smtpAppQuery?: Resolver<ResolversTypes['SmtpAppQuery'], ParentType, ContextType>;
}>;

export type SmtpAppMutationResolvers<ContextType = AppGraphQLHandlerContext, ParentType extends ResolversParentTypes['SmtpAppMutation'] = ResolversParentTypes['SmtpAppMutation']> = ResolversObject<{
  smtpConfigurationCreate?: Resolver<ResolversTypes['SmtpConfigurationCreatePayload'], ParentType, ContextType, RequireFields<SmtpAppMutationSmtpConfigurationCreateArgs, 'input'>>;
  smtpConfigurationDelete?: Resolver<ResolversTypes['SmtpConfigurationDeletePayload'], ParentType, ContextType, RequireFields<SmtpAppMutationSmtpConfigurationDeleteArgs, 'smtpConfigurationId'>>;
  smtpConfigurationUpdate?: Resolver<ResolversTypes['SmtpConfigurationUpdatePayload'], ParentType, ContextType, RequireFields<SmtpAppMutationSmtpConfigurationUpdateArgs, 'operations' | 'smtpConfigurationId'>>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type SmtpAppQueryResolvers<ContextType = AppGraphQLHandlerContext, ParentType extends ResolversParentTypes['SmtpAppQuery'] = ResolversParentTypes['SmtpAppQuery']> = ResolversObject<{
  smtpConfiguration?: Resolver<Maybe<ResolversTypes['SmtpConfiguration']>, ParentType, ContextType, RequireFields<SmtpAppQuerySmtpConfigurationArgs, 'id'>>;
  smtpConfigurations?: Resolver<ResolversTypes['SmtpConfigurationConnection'], ParentType, ContextType, Partial<SmtpAppQuerySmtpConfigurationsArgs>>;
  smtpProviderPresets?: Resolver<Array<ResolversTypes['SmtpProviderPreset']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type SmtpConfigurationResolvers<ContextType = AppGraphQLHandlerContext, ParentType extends ResolversParentTypes['SmtpConfiguration'] = ResolversParentTypes['SmtpConfiguration']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['SmtpConfiguration']>, { __typename: 'SmtpConfiguration' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  displayName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  hasPassword?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  host?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  port?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  provider?: Resolver<ResolversTypes['SmtpConfigurationProvider'], ParentType, ContextType>;
  security?: Resolver<ResolversTypes['SmtpConfigurationSecurity'], ParentType, ContextType>;
  status?: Resolver<ResolversTypes['SmtpConfigurationStatus'], ParentType, ContextType>;
  updatedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  username?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type SmtpConfigurationConnectionResolvers<ContextType = AppGraphQLHandlerContext, ParentType extends ResolversParentTypes['SmtpConfigurationConnection'] = ResolversParentTypes['SmtpConfigurationConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['SmtpConfigurationEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type SmtpConfigurationCreatePayloadResolvers<ContextType = AppGraphQLHandlerContext, ParentType extends ResolversParentTypes['SmtpConfigurationCreatePayload'] = ResolversParentTypes['SmtpConfigurationCreatePayload']> = ResolversObject<{
  smtpConfiguration?: Resolver<Maybe<ResolversTypes['SmtpConfiguration']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type SmtpConfigurationDeletePayloadResolvers<ContextType = AppGraphQLHandlerContext, ParentType extends ResolversParentTypes['SmtpConfigurationDeletePayload'] = ResolversParentTypes['SmtpConfigurationDeletePayload']> = ResolversObject<{
  deletedSmtpConfigurationId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type SmtpConfigurationEdgeResolvers<ContextType = AppGraphQLHandlerContext, ParentType extends ResolversParentTypes['SmtpConfigurationEdge'] = ResolversParentTypes['SmtpConfigurationEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['SmtpConfiguration'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type SmtpConfigurationOperationResultResolvers<ContextType = AppGraphQLHandlerContext, ParentType extends ResolversParentTypes['SmtpConfigurationOperationResult'] = ResolversParentTypes['SmtpConfigurationOperationResult']> = ResolversObject<{
  applied?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  entityId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  errors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  type?: Resolver<ResolversTypes['SmtpConfigurationOperationType'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type SmtpConfigurationUpdatePayloadResolvers<ContextType = AppGraphQLHandlerContext, ParentType extends ResolversParentTypes['SmtpConfigurationUpdatePayload'] = ResolversParentTypes['SmtpConfigurationUpdatePayload']> = ResolversObject<{
  operationResults?: Resolver<Array<ResolversTypes['SmtpConfigurationOperationResult']>, ParentType, ContextType>;
  smtpConfiguration?: Resolver<Maybe<ResolversTypes['SmtpConfiguration']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type SmtpProviderPresetResolvers<ContextType = AppGraphQLHandlerContext, ParentType extends ResolversParentTypes['SmtpProviderPreset'] = ResolversParentTypes['SmtpProviderPreset']> = ResolversObject<{
  host?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  label?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  port?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  provider?: Resolver<ResolversTypes['SmtpConfigurationProvider'], ParentType, ContextType>;
  security?: Resolver<ResolversTypes['SmtpConfigurationSecurity'], ParentType, ContextType>;
  username?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export interface UrlScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['URL'], any> {
  name: 'URL';
}

export type UserErrorResolvers<ContextType = AppGraphQLHandlerContext, ParentType extends ResolversParentTypes['UserError'] = ResolversParentTypes['UserError']> = ResolversObject<{
  __resolveType: TypeResolveFn<'GenericUserError', ParentType, ContextType>;
  code?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  field?: Resolver<Maybe<Array<ResolversTypes['String']>>, ParentType, ContextType>;
  message?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
}>;

export type Resolvers<ContextType = AppGraphQLHandlerContext> = ResolversObject<{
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
  SmtpAppMutation?: SmtpAppMutationResolvers<ContextType>;
  SmtpAppQuery?: SmtpAppQueryResolvers<ContextType>;
  SmtpConfiguration?: SmtpConfigurationResolvers<ContextType>;
  SmtpConfigurationConnection?: SmtpConfigurationConnectionResolvers<ContextType>;
  SmtpConfigurationCreatePayload?: SmtpConfigurationCreatePayloadResolvers<ContextType>;
  SmtpConfigurationDeletePayload?: SmtpConfigurationDeletePayloadResolvers<ContextType>;
  SmtpConfigurationEdge?: SmtpConfigurationEdgeResolvers<ContextType>;
  SmtpConfigurationOperationResult?: SmtpConfigurationOperationResultResolvers<ContextType>;
  SmtpConfigurationUpdatePayload?: SmtpConfigurationUpdatePayloadResolvers<ContextType>;
  SmtpProviderPreset?: SmtpProviderPresetResolvers<ContextType>;
  URL?: GraphQLScalarType;
  UserError?: UserErrorResolvers<ContextType>;
}>;

