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
  notificationsMutation: NotificationsMutation;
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

export enum NotificationAudience {
  Staff = 'STAFF',
  User = 'USER'
}

export enum NotificationChannel {
  Email = 'EMAIL',
  Sms = 'SMS'
}

export type NotificationChannelOperationInput = {
  values: NotificationChannelSettingInput;
};

export type NotificationChannelSetEnabledPayload = {
  __typename?: 'NotificationChannelSetEnabledPayload';
  setting: Maybe<NotificationChannelSetting>;
  userErrors: Array<GenericUserError>;
};

export type NotificationChannelSetting = {
  __typename?: 'NotificationChannelSetting';
  channel: NotificationChannel;
  definitionKey: Scalars['String']['output'];
  enabled: Scalars['Boolean']['output'];
  replyTo: Maybe<Scalars['String']['output']>;
  senderEmail: Maybe<Scalars['String']['output']>;
  senderName: Maybe<Scalars['String']['output']>;
  updatedAt: Maybe<Scalars['DateTime']['output']>;
};

export type NotificationChannelSettingInput = {
  channel: NotificationChannel;
  enabled: Scalars['Boolean']['input'];
  key: Scalars['String']['input'];
  replyTo?: InputMaybe<Scalars['String']['input']>;
  senderEmail?: InputMaybe<Scalars['String']['input']>;
  senderName?: InputMaybe<Scalars['String']['input']>;
};

export type NotificationConfigurationOperationResult = {
  __typename?: 'NotificationConfigurationOperationResult';
  applied: Scalars['Boolean']['output'];
  channelSetting: Maybe<NotificationChannelSetting>;
  definitionSetting: Maybe<NotificationDefinitionSetting>;
  entityId: Maybe<Scalars['ID']['output']>;
  errors: Array<GenericUserError>;
  staffRecipient: Maybe<StaffNotificationRecipient>;
  template: Maybe<NotificationEffectiveTemplate>;
  type: NotificationConfigurationOperationType;
};

export enum NotificationConfigurationOperationType {
  Channel = 'CHANNEL',
  Definition = 'DEFINITION',
  StaffRecipient = 'STAFF_RECIPIENT',
  Template = 'TEMPLATE'
}

export type NotificationConfigurationUpdateInput = {
  channels?: InputMaybe<Array<NotificationChannelOperationInput>>;
  definitions?: InputMaybe<Array<NotificationDefinitionOperationInput>>;
  staffRecipients?: InputMaybe<Array<StaffNotificationRecipientOperationInput>>;
  templates?: InputMaybe<Array<NotificationTemplateOperationInput>>;
};

export type NotificationConfigurationUpdatePayload = {
  __typename?: 'NotificationConfigurationUpdatePayload';
  operationResults: Array<NotificationConfigurationOperationResult>;
  userErrors: Array<GenericUserError>;
};

export type NotificationDefinition = {
  __typename?: 'NotificationDefinition';
  activeChannels: Array<NotificationChannel>;
  allowedChannels: Array<NotificationChannel>;
  audience: NotificationAudience;
  defaultChannels: Array<NotificationChannel>;
  enabled: Scalars['Boolean']['output'];
  key: Scalars['String']['output'];
  optional: Scalars['Boolean']['output'];
  title: Scalars['String']['output'];
  variables: Array<NotificationTemplateVariable>;
};

export type NotificationDefinitionOperationInput = {
  enabled: Scalars['Boolean']['input'];
  key: Scalars['String']['input'];
};

export type NotificationDefinitionSetEnabledInput = {
  enabled: Scalars['Boolean']['input'];
  key: Scalars['String']['input'];
};

export type NotificationDefinitionSetEnabledPayload = {
  __typename?: 'NotificationDefinitionSetEnabledPayload';
  setting: Maybe<NotificationDefinitionSetting>;
  userErrors: Array<GenericUserError>;
};

export type NotificationDefinitionSetting = {
  __typename?: 'NotificationDefinitionSetting';
  definitionKey: Scalars['String']['output'];
  enabled: Scalars['Boolean']['output'];
  updatedAt: Scalars['DateTime']['output'];
};

export type NotificationEffectiveTemplate = {
  __typename?: 'NotificationEffectiveTemplate';
  bodyTemplate: Scalars['String']['output'];
  channel: NotificationChannel;
  key: Scalars['String']['output'];
  locale: LocaleCode;
  plainTextTemplate: Maybe<Scalars['String']['output']>;
  revision: Maybe<Scalars['Int']['output']>;
  revisionId: Maybe<Scalars['ID']['output']>;
  source: Scalars['String']['output'];
  sourceVersion: Maybe<Scalars['String']['output']>;
  subjectTemplate: Maybe<Scalars['String']['output']>;
};

export type NotificationPreview = {
  __typename?: 'NotificationPreview';
  html: Maybe<Scalars['String']['output']>;
  locale: LocaleCode;
  sms: Maybe<NotificationSmsMetrics>;
  subject: Maybe<Scalars['String']['output']>;
  text: Scalars['String']['output'];
  warnings: Array<Scalars['String']['output']>;
};

export type NotificationPreviewInput = {
  bodyTemplate?: InputMaybe<Scalars['String']['input']>;
  channel: NotificationChannel;
  key: Scalars['String']['input'];
  locale?: InputMaybe<LocaleCode>;
  plainTextTemplate?: InputMaybe<Scalars['String']['input']>;
  subjectTemplate?: InputMaybe<Scalars['String']['input']>;
};

export type NotificationPreviewPayload = {
  __typename?: 'NotificationPreviewPayload';
  preview: Maybe<NotificationPreview>;
  userErrors: Array<GenericUserError>;
};

export type NotificationSendTestPayload = {
  __typename?: 'NotificationSendTestPayload';
  userErrors: Array<GenericUserError>;
  workflow: Maybe<NotificationWorkflowPayload>;
};

export type NotificationSmsMetrics = {
  __typename?: 'NotificationSmsMetrics';
  encoding: Scalars['String']['output'];
  length: Scalars['Int']['output'];
  segmentCount: Scalars['Int']['output'];
};

export type NotificationTemplateOperationInput = {
  values: NotificationTemplateUpdateInput;
};

export type NotificationTemplateUpdateInput = {
  bodyTemplate: Scalars['String']['input'];
  channel: NotificationChannel;
  key: Scalars['String']['input'];
  locale: LocaleCode;
  plainTextTemplate?: InputMaybe<Scalars['String']['input']>;
  subjectTemplate?: InputMaybe<Scalars['String']['input']>;
};

export type NotificationTemplateUpdatePayload = {
  __typename?: 'NotificationTemplateUpdatePayload';
  template: Maybe<NotificationEffectiveTemplate>;
  userErrors: Array<GenericUserError>;
};

export type NotificationTemplateVariable = {
  __typename?: 'NotificationTemplateVariable';
  children: Maybe<Array<NotificationTemplateVariable>>;
  description: Scalars['String']['output'];
  path: Scalars['String']['output'];
  required: Scalars['Boolean']['output'];
  type: Scalars['String']['output'];
};

export type NotificationTestMessageInput = {
  channel: NotificationChannel;
  email?: InputMaybe<Scalars['String']['input']>;
  key: Scalars['String']['input'];
  locale?: InputMaybe<LocaleCode>;
  name?: InputMaybe<Scalars['String']['input']>;
  phone?: InputMaybe<Scalars['String']['input']>;
  recipientId?: InputMaybe<Scalars['ID']['input']>;
  userId?: InputMaybe<Scalars['ID']['input']>;
};

export type NotificationWorkflowPayload = {
  __typename?: 'NotificationWorkflowPayload';
  accepted: Scalars['Boolean']['output'];
  workflowId: Scalars['String']['output'];
};

export type NotificationsMutation = {
  __typename?: 'NotificationsMutation';
  notificationConfigurationUpdate: NotificationConfigurationUpdatePayload;
  notificationPreview: NotificationPreviewPayload;
  notificationSendTest: NotificationSendTestPayload;
};


export type NotificationsMutationNotificationConfigurationUpdateArgs = {
  operations: NotificationConfigurationUpdateInput;
};


export type NotificationsMutationNotificationPreviewArgs = {
  input: NotificationPreviewInput;
};


export type NotificationsMutationNotificationSendTestArgs = {
  input: NotificationTestMessageInput;
};

export type NotificationsQuery = {
  __typename?: 'NotificationsQuery';
  channelSettings: Array<NotificationChannelSetting>;
  definitions: Array<NotificationDefinition>;
  staffRecipients: Array<StaffNotificationRecipient>;
  template: NotificationEffectiveTemplate;
};


export type NotificationsQueryChannelSettingsArgs = {
  key: Scalars['String']['input'];
};


export type NotificationsQueryTemplateArgs = {
  channel: NotificationChannel;
  key: Scalars['String']['input'];
  locale: LocaleCode;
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
  notificationsQuery: NotificationsQuery;
};

export type StaffNotificationRecipient = {
  __typename?: 'StaffNotificationRecipient';
  createdAt: Scalars['DateTime']['output'];
  email: Scalars['String']['output'];
  enabled: Scalars['Boolean']['output'];
  eventKeys: Array<Scalars['String']['output']>;
  id: Scalars['ID']['output'];
  locale: LocaleCode;
  name: Scalars['String']['output'];
  timezone: Scalars['String']['output'];
  updatedAt: Scalars['DateTime']['output'];
  userId: Maybe<Scalars['ID']['output']>;
};

export type StaffNotificationRecipientInput = {
  email: Scalars['String']['input'];
  enabled: Scalars['Boolean']['input'];
  eventKeys: Array<Scalars['String']['input']>;
  locale: LocaleCode;
  name: Scalars['String']['input'];
  timezone: Scalars['String']['input'];
  userId?: InputMaybe<Scalars['ID']['input']>;
};

export enum StaffNotificationRecipientOperationAction {
  Create = 'CREATE',
  Delete = 'DELETE',
  Update = 'UPDATE'
}

export type StaffNotificationRecipientOperationInput = {
  action: StaffNotificationRecipientOperationAction;
  recipientId?: InputMaybe<Scalars['ID']['input']>;
  values?: InputMaybe<StaffNotificationRecipientInput>;
};

export type StaffRecipientDeleteInput = {
  id: Scalars['ID']['input'];
};

export type StaffRecipientDeletePayload = {
  __typename?: 'StaffRecipientDeletePayload';
  deletedStaffRecipientId: Maybe<Scalars['ID']['output']>;
  userErrors: Array<GenericUserError>;
};

export type StaffRecipientUpsertPayload = {
  __typename?: 'StaffRecipientUpsertPayload';
  recipient: Maybe<StaffNotificationRecipient>;
  userErrors: Array<GenericUserError>;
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
  Node: never;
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
  NotificationAudience: NotificationAudience;
  NotificationChannel: NotificationChannel;
  NotificationChannelOperationInput: NotificationChannelOperationInput;
  NotificationChannelSetEnabledPayload: ResolverTypeWrapper<NotificationChannelSetEnabledPayload>;
  NotificationChannelSetting: ResolverTypeWrapper<NotificationChannelSetting>;
  Boolean: ResolverTypeWrapper<Scalars['Boolean']['output']>;
  NotificationChannelSettingInput: NotificationChannelSettingInput;
  NotificationConfigurationOperationResult: ResolverTypeWrapper<NotificationConfigurationOperationResult>;
  NotificationConfigurationOperationType: NotificationConfigurationOperationType;
  NotificationConfigurationUpdateInput: NotificationConfigurationUpdateInput;
  NotificationConfigurationUpdatePayload: ResolverTypeWrapper<NotificationConfigurationUpdatePayload>;
  NotificationDefinition: ResolverTypeWrapper<NotificationDefinition>;
  NotificationDefinitionOperationInput: NotificationDefinitionOperationInput;
  NotificationDefinitionSetEnabledInput: NotificationDefinitionSetEnabledInput;
  NotificationDefinitionSetEnabledPayload: ResolverTypeWrapper<NotificationDefinitionSetEnabledPayload>;
  NotificationDefinitionSetting: ResolverTypeWrapper<NotificationDefinitionSetting>;
  NotificationEffectiveTemplate: ResolverTypeWrapper<NotificationEffectiveTemplate>;
  Int: ResolverTypeWrapper<Scalars['Int']['output']>;
  NotificationPreview: ResolverTypeWrapper<NotificationPreview>;
  NotificationPreviewInput: NotificationPreviewInput;
  NotificationPreviewPayload: ResolverTypeWrapper<NotificationPreviewPayload>;
  NotificationSendTestPayload: ResolverTypeWrapper<NotificationSendTestPayload>;
  NotificationSmsMetrics: ResolverTypeWrapper<NotificationSmsMetrics>;
  NotificationTemplateOperationInput: NotificationTemplateOperationInput;
  NotificationTemplateUpdateInput: NotificationTemplateUpdateInput;
  NotificationTemplateUpdatePayload: ResolverTypeWrapper<NotificationTemplateUpdatePayload>;
  NotificationTemplateVariable: ResolverTypeWrapper<NotificationTemplateVariable>;
  NotificationTestMessageInput: NotificationTestMessageInput;
  NotificationWorkflowPayload: ResolverTypeWrapper<NotificationWorkflowPayload>;
  NotificationsMutation: ResolverTypeWrapper<NotificationsMutation>;
  NotificationsQuery: ResolverTypeWrapper<NotificationsQuery>;
  PageInfo: ResolverTypeWrapper<PageInfo>;
  Query: ResolverTypeWrapper<{}>;
  StaffNotificationRecipient: ResolverTypeWrapper<StaffNotificationRecipient>;
  StaffNotificationRecipientInput: StaffNotificationRecipientInput;
  StaffNotificationRecipientOperationAction: StaffNotificationRecipientOperationAction;
  StaffNotificationRecipientOperationInput: StaffNotificationRecipientOperationInput;
  StaffRecipientDeleteInput: StaffRecipientDeleteInput;
  StaffRecipientDeletePayload: ResolverTypeWrapper<StaffRecipientDeletePayload>;
  StaffRecipientUpsertPayload: ResolverTypeWrapper<StaffRecipientUpsertPayload>;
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
  NotificationChannelOperationInput: NotificationChannelOperationInput;
  NotificationChannelSetEnabledPayload: NotificationChannelSetEnabledPayload;
  NotificationChannelSetting: NotificationChannelSetting;
  Boolean: Scalars['Boolean']['output'];
  NotificationChannelSettingInput: NotificationChannelSettingInput;
  NotificationConfigurationOperationResult: NotificationConfigurationOperationResult;
  NotificationConfigurationUpdateInput: NotificationConfigurationUpdateInput;
  NotificationConfigurationUpdatePayload: NotificationConfigurationUpdatePayload;
  NotificationDefinition: NotificationDefinition;
  NotificationDefinitionOperationInput: NotificationDefinitionOperationInput;
  NotificationDefinitionSetEnabledInput: NotificationDefinitionSetEnabledInput;
  NotificationDefinitionSetEnabledPayload: NotificationDefinitionSetEnabledPayload;
  NotificationDefinitionSetting: NotificationDefinitionSetting;
  NotificationEffectiveTemplate: NotificationEffectiveTemplate;
  Int: Scalars['Int']['output'];
  NotificationPreview: NotificationPreview;
  NotificationPreviewInput: NotificationPreviewInput;
  NotificationPreviewPayload: NotificationPreviewPayload;
  NotificationSendTestPayload: NotificationSendTestPayload;
  NotificationSmsMetrics: NotificationSmsMetrics;
  NotificationTemplateOperationInput: NotificationTemplateOperationInput;
  NotificationTemplateUpdateInput: NotificationTemplateUpdateInput;
  NotificationTemplateUpdatePayload: NotificationTemplateUpdatePayload;
  NotificationTemplateVariable: NotificationTemplateVariable;
  NotificationTestMessageInput: NotificationTestMessageInput;
  NotificationWorkflowPayload: NotificationWorkflowPayload;
  NotificationsMutation: NotificationsMutation;
  NotificationsQuery: NotificationsQuery;
  PageInfo: PageInfo;
  Query: {};
  StaffNotificationRecipient: StaffNotificationRecipient;
  StaffNotificationRecipientInput: StaffNotificationRecipientInput;
  StaffNotificationRecipientOperationInput: StaffNotificationRecipientOperationInput;
  StaffRecipientDeleteInput: StaffRecipientDeleteInput;
  StaffRecipientDeletePayload: StaffRecipientDeletePayload;
  StaffRecipientUpsertPayload: StaffRecipientUpsertPayload;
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
  notificationsMutation?: Resolver<ResolversTypes['NotificationsMutation'], ParentType, ContextType>;
}>;

export type NodeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Node'] = ResolversParentTypes['Node']> = ResolversObject<{
  __resolveType: TypeResolveFn<null, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
}>;

export type NotificationChannelSetEnabledPayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['NotificationChannelSetEnabledPayload'] = ResolversParentTypes['NotificationChannelSetEnabledPayload']> = ResolversObject<{
  setting?: Resolver<Maybe<ResolversTypes['NotificationChannelSetting']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type NotificationChannelSettingResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['NotificationChannelSetting'] = ResolversParentTypes['NotificationChannelSetting']> = ResolversObject<{
  channel?: Resolver<ResolversTypes['NotificationChannel'], ParentType, ContextType>;
  definitionKey?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  enabled?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  replyTo?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  senderEmail?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  senderName?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  updatedAt?: Resolver<Maybe<ResolversTypes['DateTime']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type NotificationConfigurationOperationResultResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['NotificationConfigurationOperationResult'] = ResolversParentTypes['NotificationConfigurationOperationResult']> = ResolversObject<{
  applied?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  channelSetting?: Resolver<Maybe<ResolversTypes['NotificationChannelSetting']>, ParentType, ContextType>;
  definitionSetting?: Resolver<Maybe<ResolversTypes['NotificationDefinitionSetting']>, ParentType, ContextType>;
  entityId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  errors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  staffRecipient?: Resolver<Maybe<ResolversTypes['StaffNotificationRecipient']>, ParentType, ContextType>;
  template?: Resolver<Maybe<ResolversTypes['NotificationEffectiveTemplate']>, ParentType, ContextType>;
  type?: Resolver<ResolversTypes['NotificationConfigurationOperationType'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type NotificationConfigurationUpdatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['NotificationConfigurationUpdatePayload'] = ResolversParentTypes['NotificationConfigurationUpdatePayload']> = ResolversObject<{
  operationResults?: Resolver<Array<ResolversTypes['NotificationConfigurationOperationResult']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type NotificationDefinitionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['NotificationDefinition'] = ResolversParentTypes['NotificationDefinition']> = ResolversObject<{
  activeChannels?: Resolver<Array<ResolversTypes['NotificationChannel']>, ParentType, ContextType>;
  allowedChannels?: Resolver<Array<ResolversTypes['NotificationChannel']>, ParentType, ContextType>;
  audience?: Resolver<ResolversTypes['NotificationAudience'], ParentType, ContextType>;
  defaultChannels?: Resolver<Array<ResolversTypes['NotificationChannel']>, ParentType, ContextType>;
  enabled?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  key?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  optional?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  title?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  variables?: Resolver<Array<ResolversTypes['NotificationTemplateVariable']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type NotificationDefinitionSetEnabledPayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['NotificationDefinitionSetEnabledPayload'] = ResolversParentTypes['NotificationDefinitionSetEnabledPayload']> = ResolversObject<{
  setting?: Resolver<Maybe<ResolversTypes['NotificationDefinitionSetting']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type NotificationDefinitionSettingResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['NotificationDefinitionSetting'] = ResolversParentTypes['NotificationDefinitionSetting']> = ResolversObject<{
  definitionKey?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  enabled?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  updatedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type NotificationEffectiveTemplateResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['NotificationEffectiveTemplate'] = ResolversParentTypes['NotificationEffectiveTemplate']> = ResolversObject<{
  bodyTemplate?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  channel?: Resolver<ResolversTypes['NotificationChannel'], ParentType, ContextType>;
  key?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  locale?: Resolver<ResolversTypes['LocaleCode'], ParentType, ContextType>;
  plainTextTemplate?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  revision?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  revisionId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  source?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  sourceVersion?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  subjectTemplate?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type NotificationPreviewResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['NotificationPreview'] = ResolversParentTypes['NotificationPreview']> = ResolversObject<{
  html?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  locale?: Resolver<ResolversTypes['LocaleCode'], ParentType, ContextType>;
  sms?: Resolver<Maybe<ResolversTypes['NotificationSmsMetrics']>, ParentType, ContextType>;
  subject?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  text?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  warnings?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type NotificationPreviewPayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['NotificationPreviewPayload'] = ResolversParentTypes['NotificationPreviewPayload']> = ResolversObject<{
  preview?: Resolver<Maybe<ResolversTypes['NotificationPreview']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type NotificationSendTestPayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['NotificationSendTestPayload'] = ResolversParentTypes['NotificationSendTestPayload']> = ResolversObject<{
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  workflow?: Resolver<Maybe<ResolversTypes['NotificationWorkflowPayload']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type NotificationSmsMetricsResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['NotificationSmsMetrics'] = ResolversParentTypes['NotificationSmsMetrics']> = ResolversObject<{
  encoding?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  length?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  segmentCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type NotificationTemplateUpdatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['NotificationTemplateUpdatePayload'] = ResolversParentTypes['NotificationTemplateUpdatePayload']> = ResolversObject<{
  template?: Resolver<Maybe<ResolversTypes['NotificationEffectiveTemplate']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type NotificationTemplateVariableResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['NotificationTemplateVariable'] = ResolversParentTypes['NotificationTemplateVariable']> = ResolversObject<{
  children?: Resolver<Maybe<Array<ResolversTypes['NotificationTemplateVariable']>>, ParentType, ContextType>;
  description?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  path?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  required?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  type?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type NotificationWorkflowPayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['NotificationWorkflowPayload'] = ResolversParentTypes['NotificationWorkflowPayload']> = ResolversObject<{
  accepted?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  workflowId?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type NotificationsMutationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['NotificationsMutation'] = ResolversParentTypes['NotificationsMutation']> = ResolversObject<{
  notificationConfigurationUpdate?: Resolver<ResolversTypes['NotificationConfigurationUpdatePayload'], ParentType, ContextType, RequireFields<NotificationsMutationNotificationConfigurationUpdateArgs, 'operations'>>;
  notificationPreview?: Resolver<ResolversTypes['NotificationPreviewPayload'], ParentType, ContextType, RequireFields<NotificationsMutationNotificationPreviewArgs, 'input'>>;
  notificationSendTest?: Resolver<ResolversTypes['NotificationSendTestPayload'], ParentType, ContextType, RequireFields<NotificationsMutationNotificationSendTestArgs, 'input'>>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type NotificationsQueryResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['NotificationsQuery'] = ResolversParentTypes['NotificationsQuery']> = ResolversObject<{
  channelSettings?: Resolver<Array<ResolversTypes['NotificationChannelSetting']>, ParentType, ContextType, RequireFields<NotificationsQueryChannelSettingsArgs, 'key'>>;
  definitions?: Resolver<Array<ResolversTypes['NotificationDefinition']>, ParentType, ContextType>;
  staffRecipients?: Resolver<Array<ResolversTypes['StaffNotificationRecipient']>, ParentType, ContextType>;
  template?: Resolver<ResolversTypes['NotificationEffectiveTemplate'], ParentType, ContextType, RequireFields<NotificationsQueryTemplateArgs, 'channel' | 'key' | 'locale'>>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type PageInfoResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['PageInfo'] = ResolversParentTypes['PageInfo']> = ResolversObject<{
  endCursor?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  hasNextPage?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  hasPreviousPage?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  startCursor?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type QueryResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Query'] = ResolversParentTypes['Query']> = ResolversObject<{
  notificationsQuery?: Resolver<ResolversTypes['NotificationsQuery'], ParentType, ContextType>;
}>;

export type StaffNotificationRecipientResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['StaffNotificationRecipient'] = ResolversParentTypes['StaffNotificationRecipient']> = ResolversObject<{
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  email?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  enabled?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  eventKeys?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  locale?: Resolver<ResolversTypes['LocaleCode'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  timezone?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  updatedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  userId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type StaffRecipientDeletePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['StaffRecipientDeletePayload'] = ResolversParentTypes['StaffRecipientDeletePayload']> = ResolversObject<{
  deletedStaffRecipientId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type StaffRecipientUpsertPayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['StaffRecipientUpsertPayload'] = ResolversParentTypes['StaffRecipientUpsertPayload']> = ResolversObject<{
  recipient?: Resolver<Maybe<ResolversTypes['StaffNotificationRecipient']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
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

export type Resolvers<ContextType = ServiceContext> = ResolversObject<{
  BigInt?: GraphQLScalarType;
  DateTime?: GraphQLScalarType;
  Decimal?: GraphQLScalarType;
  Email?: GraphQLScalarType;
  GenericUserError?: GenericUserErrorResolvers<ContextType>;
  JSON?: GraphQLScalarType;
  LocaleCode?: LocaleCodeResolvers;
  Mutation?: MutationResolvers<ContextType>;
  Node?: NodeResolvers<ContextType>;
  NotificationChannelSetEnabledPayload?: NotificationChannelSetEnabledPayloadResolvers<ContextType>;
  NotificationChannelSetting?: NotificationChannelSettingResolvers<ContextType>;
  NotificationConfigurationOperationResult?: NotificationConfigurationOperationResultResolvers<ContextType>;
  NotificationConfigurationUpdatePayload?: NotificationConfigurationUpdatePayloadResolvers<ContextType>;
  NotificationDefinition?: NotificationDefinitionResolvers<ContextType>;
  NotificationDefinitionSetEnabledPayload?: NotificationDefinitionSetEnabledPayloadResolvers<ContextType>;
  NotificationDefinitionSetting?: NotificationDefinitionSettingResolvers<ContextType>;
  NotificationEffectiveTemplate?: NotificationEffectiveTemplateResolvers<ContextType>;
  NotificationPreview?: NotificationPreviewResolvers<ContextType>;
  NotificationPreviewPayload?: NotificationPreviewPayloadResolvers<ContextType>;
  NotificationSendTestPayload?: NotificationSendTestPayloadResolvers<ContextType>;
  NotificationSmsMetrics?: NotificationSmsMetricsResolvers<ContextType>;
  NotificationTemplateUpdatePayload?: NotificationTemplateUpdatePayloadResolvers<ContextType>;
  NotificationTemplateVariable?: NotificationTemplateVariableResolvers<ContextType>;
  NotificationWorkflowPayload?: NotificationWorkflowPayloadResolvers<ContextType>;
  NotificationsMutation?: NotificationsMutationResolvers<ContextType>;
  NotificationsQuery?: NotificationsQueryResolvers<ContextType>;
  PageInfo?: PageInfoResolvers<ContextType>;
  Query?: QueryResolvers<ContextType>;
  StaffNotificationRecipient?: StaffNotificationRecipientResolvers<ContextType>;
  StaffRecipientDeletePayload?: StaffRecipientDeletePayloadResolvers<ContextType>;
  StaffRecipientUpsertPayload?: StaffRecipientUpsertPayloadResolvers<ContextType>;
  URL?: GraphQLScalarType;
  UserError?: UserErrorResolvers<ContextType>;
}>;

