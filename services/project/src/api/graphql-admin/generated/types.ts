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

export type File = {
  __typename?: 'File';
  id: Scalars['ID']['output'];
};

/** Generic implementation of UserError. */
export type GenericUserError = UserError & {
  __typename?: 'GenericUserError';
  /** Machine-readable error code. */
  code: Maybe<Scalars['String']['output']>;
  /**
   * Path segments identifying the input field associated with the error; null when the error is not
   * tied to a specific field.
   */
  field: Maybe<Array<Scalars['String']['output']>>;
  /** Human-readable error message. */
  message: Scalars['String']['output'];
};

/** Locale configuration for the project. */
export type Locale = {
  __typename?: 'Locale';
  /** BCP 47 locale code. */
  code: LocaleCode;
  /** Whether this locale is currently active for the project. */
  isActive: Scalars['Boolean']['output'];
  /** Display name of the locale. */
  name: Scalars['String']['output'];
};

export { LocaleCode };

export type Membership = {
  __typename?: 'Membership';
  domain: Scalars['String']['output'];
  organizationId: Scalars['ID']['output'];
};

export type Mutation = {
  __typename?: 'Mutation';
  /** Project-related mutations. */
  projectMutation: ProjectMutation;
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

export type Organization = {
  __typename?: 'Organization';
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

/** A project owned by an organization, with its own locales, branding, and operational settings. */
export type Project = Node & {
  __typename?: 'Project';
  /** Project address. */
  address: Maybe<ProjectAddress>;
  /** Project brand assets, colors, copy, and social links. */
  brand: ProjectBrand;
  /** Project contact details and ordered phone numbers. */
  contactDetails: ProjectContactDetails;
  /** Timestamp when the project was created. */
  createdAt: Scalars['DateTime']['output'];
  /** Default locale for new content. */
  defaultLocale: LocaleCode;
  /** Regional defaults. */
  defaults: ProjectDefaults;
  /** Display name of the project. */
  displayName: Scalars['String']['output'];
  /** Contact email address for the project. */
  email: Maybe<Scalars['Email']['output']>;
  /** Unique identifier of the project. */
  id: Scalars['ID']['output'];
  /** All configured languages, including inactive drafts. */
  languageSettings: Array<Locale>;
  /** List of enabled locale codes for the project. */
  locales: Array<LocaleCode>;
  /** Membership and permissions for the current user in this project, resolved by IAM. */
  membership: Membership;
  /** URL-friendly unique identifier. */
  name: Scalars['String']['output'];
  /** Organization that owns this project (federation reference). */
  organization: Maybe<Organization>;
  /** Current operational status of the project. */
  status: ProjectStatus;
  /** IANA timezone identifier for the project. */
  timezone: Scalars['String']['output'];
  /** Timestamp when the project was last updated. */
  updatedAt: Scalars['DateTime']['output'];
};

export type ProjectAddress = {
  __typename?: 'ProjectAddress';
  addressLine1: Maybe<Scalars['String']['output']>;
  addressLine2: Maybe<Scalars['String']['output']>;
  administrativeArea: Maybe<Scalars['String']['output']>;
  city: Maybe<Scalars['String']['output']>;
  companyName: Maybe<Scalars['String']['output']>;
  countryCode: Scalars['String']['output'];
  postalCode: Maybe<Scalars['String']['output']>;
};

export type ProjectAddressUpdateInput = {
  addressLine1?: InputMaybe<Scalars['String']['input']>;
  addressLine2?: InputMaybe<Scalars['String']['input']>;
  administrativeArea?: InputMaybe<Scalars['String']['input']>;
  city?: InputMaybe<Scalars['String']['input']>;
  companyName?: InputMaybe<Scalars['String']['input']>;
  countryCode: Scalars['String']['input'];
  postalCode?: InputMaybe<Scalars['String']['input']>;
};

export type ProjectBrand = {
  __typename?: 'ProjectBrand';
  coverImage: Maybe<File>;
  defaultLogo: Maybe<File>;
  primaryColor: Scalars['String']['output'];
  secondaryColor: Scalars['String']['output'];
  shortDescription: Maybe<Scalars['String']['output']>;
  slogan: Maybe<Scalars['String']['output']>;
  socialLinks: Array<ProjectSocialLink>;
  squareLogo: Maybe<File>;
};

export type ProjectBrandUpdateInput = {
  coverImageId?: InputMaybe<Scalars['ID']['input']>;
  defaultLogoId?: InputMaybe<Scalars['ID']['input']>;
  primaryColor: Scalars['String']['input'];
  secondaryColor: Scalars['String']['input'];
  shortDescription?: InputMaybe<Scalars['String']['input']>;
  slogan?: InputMaybe<Scalars['String']['input']>;
  socialLinks: Array<ProjectSocialLinkInput>;
  squareLogoId?: InputMaybe<Scalars['ID']['input']>;
};

export type ProjectConnection = {
  __typename?: 'ProjectConnection';
  edges: Array<ProjectEdge>;
  pageInfo: PageInfo;
  totalCount: Scalars['Int']['output'];
};

export type ProjectContactDetails = {
  __typename?: 'ProjectContactDetails';
  email: Maybe<Scalars['Email']['output']>;
  name: Scalars['String']['output'];
  phoneNumbers: Array<Scalars['String']['output']>;
  slug: Scalars['String']['output'];
};

export type ProjectContactDetailsUpdateInput = {
  email?: InputMaybe<Scalars['Email']['input']>;
  name: Scalars['String']['input'];
  phoneNumbers: Array<Scalars['String']['input']>;
  slug: Scalars['String']['input'];
};

/** Input for creating a new project. */
export type ProjectCreateInput = {
  /** Display name of the project. */
  displayName: Scalars['String']['input'];
  /** Contact email address. */
  email?: InputMaybe<Scalars['Email']['input']>;
  /** Initial list of locale codes to enable. */
  locales: Array<LocaleCode>;
  /** URL-friendly unique identifier. */
  name: Scalars['String']['input'];
  /** ID of the organization where the project will be created. */
  organizationId: Scalars['ID']['input'];
  /** Initial status of the project. */
  status?: InputMaybe<ProjectStatus>;
  /** IANA timezone identifier. */
  timezone?: InputMaybe<Scalars['String']['input']>;
};

/** Payload returned after creating a project. */
export type ProjectCreatePayload = {
  __typename?: 'ProjectCreatePayload';
  /** The newly created project, null if creation failed. */
  project: Maybe<Project>;
  /** List of errors that occurred during creation. */
  userErrors: Array<GenericUserError>;
};

export type ProjectDefaults = {
  __typename?: 'ProjectDefaults';
  timezone: Scalars['String']['output'];
};

export type ProjectDefaultsUpdateInput = {
  timezone: Scalars['String']['input'];
};

/** Payload returned after deleting a project. */
export type ProjectDeletePayload = {
  __typename?: 'ProjectDeletePayload';
  /** ID of the deleted project, null if deletion failed. */
  deletedProjectId: Maybe<Scalars['ID']['output']>;
  /** List of errors that occurred during deletion. */
  userErrors: Array<GenericUserError>;
};

export type ProjectEdge = {
  __typename?: 'ProjectEdge';
  cursor: Scalars['String']['output'];
  node: Project;
};

export enum ProjectLocaleOperationAction {
  Create = 'CREATE',
  Delete = 'DELETE',
  SetActive = 'SET_ACTIVE',
  SetDefault = 'SET_DEFAULT'
}

/**
 * Operation on a locale owned by the project. The order of items in this list is
 * preserved by projectUpdate.
 */
export type ProjectLocaleOperationInput = {
  action: ProjectLocaleOperationAction;
  code: LocaleCode;
  /** Required for CREATE and SET_ACTIVE; ignored by DELETE and SET_DEFAULT. */
  isActive?: InputMaybe<Scalars['Boolean']['input']>;
};

/** Mutations for project management. */
export type ProjectMutation = {
  __typename?: 'ProjectMutation';
  /** Create a new project. */
  projectCreate: ProjectCreatePayload;
  /** Delete a project. */
  projectDelete: ProjectDeletePayload;
  /** Unified project update composed from independent settings operations. */
  projectUpdate: ProjectUpdatePayload;
};


/** Mutations for project management. */
export type ProjectMutationProjectCreateArgs = {
  input: ProjectCreateInput;
};


/** Mutations for project management. */
export type ProjectMutationProjectDeleteArgs = {
  projectId: Scalars['ID']['input'];
};


/** Mutations for project management. */
export type ProjectMutationProjectUpdateArgs = {
  operations: ProjectUpdateInput;
  projectId: Scalars['ID']['input'];
};

/** Queries for project management. */
export type ProjectQuery = {
  __typename?: 'ProjectQuery';
  /** Returns the current project from context. */
  currentProject: Maybe<Project>;
  /** Returns all projects accessible to the current user in the organization. */
  projects: ProjectConnection;
};


/** Queries for project management. */
export type ProjectQueryProjectsArgs = {
  after?: InputMaybe<Scalars['String']['input']>;
  before?: InputMaybe<Scalars['String']['input']>;
  first?: InputMaybe<Scalars['Int']['input']>;
  last?: InputMaybe<Scalars['Int']['input']>;
  organizationId: Scalars['ID']['input'];
};

export type ProjectSocialLink = {
  __typename?: 'ProjectSocialLink';
  platform: Scalars['String']['output'];
  url: Scalars['String']['output'];
};

export type ProjectSocialLinkInput = {
  platform: Scalars['String']['input'];
  url: Scalars['String']['input'];
};

/** Status of a project. */
export enum ProjectStatus {
  /** Project is active and operational */
  Active = 'ACTIVE',
  /** Project is inactive and not processing requests */
  Inactive = 'INACTIVE'
}

/** Independent sections accepted by the unified project update mutation. */
export type ProjectUpdateInput = {
  address?: InputMaybe<ProjectAddressUpdateInput>;
  brand?: InputMaybe<ProjectBrandUpdateInput>;
  contactDetails?: InputMaybe<ProjectContactDetailsUpdateInput>;
  defaults?: InputMaybe<ProjectDefaultsUpdateInput>;
  locales?: InputMaybe<Array<ProjectLocaleOperationInput>>;
};

export type ProjectUpdateOperationResult = {
  __typename?: 'ProjectUpdateOperationResult';
  applied: Scalars['Boolean']['output'];
  /** Global ID of the affected owned entity when the operation addresses one. */
  entityId: Maybe<Scalars['ID']['output']>;
  errors: Array<GenericUserError>;
  type: ProjectUpdateOperationType;
};

export enum ProjectUpdateOperationType {
  AddressUpdate = 'ADDRESS_UPDATE',
  BrandUpdate = 'BRAND_UPDATE',
  ContactDetailsUpdate = 'CONTACT_DETAILS_UPDATE',
  DefaultsUpdate = 'DEFAULTS_UPDATE',
  Locale = 'LOCALE'
}

/** Payload returned after updating a project. */
export type ProjectUpdatePayload = {
  __typename?: 'ProjectUpdatePayload';
  /** Result of every requested operation in deterministic input order. */
  operationResults: Array<ProjectUpdateOperationResult>;
  /** The updated project, null if update failed. */
  project: Maybe<Project>;
  /** Aggregated errors from all operations. */
  userErrors: Array<GenericUserError>;
};

export type Query = {
  __typename?: 'Query';
  /** Project-related queries. */
  projectQuery: ProjectQuery;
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
  Node: ( Project );
  UserError: ( GenericUserError );
}>;

/** Mapping between all available schema types and the resolvers types */
export type ResolversTypes = ResolversObject<{
  BigInt: ResolverTypeWrapper<Scalars['BigInt']['output']>;
  DateTime: ResolverTypeWrapper<Scalars['DateTime']['output']>;
  Decimal: ResolverTypeWrapper<Scalars['Decimal']['output']>;
  Email: ResolverTypeWrapper<Scalars['Email']['output']>;
  File: ResolverTypeWrapper<File>;
  ID: ResolverTypeWrapper<Scalars['ID']['output']>;
  GenericUserError: ResolverTypeWrapper<GenericUserError>;
  String: ResolverTypeWrapper<Scalars['String']['output']>;
  JSON: ResolverTypeWrapper<Scalars['JSON']['output']>;
  Locale: ResolverTypeWrapper<Locale>;
  Boolean: ResolverTypeWrapper<Scalars['Boolean']['output']>;
  LocaleCode: LocaleCode;
  Membership: ResolverTypeWrapper<Membership>;
  Mutation: ResolverTypeWrapper<{}>;
  Node: ResolverTypeWrapper<ResolversInterfaceTypes<ResolversTypes>['Node']>;
  Organization: ResolverTypeWrapper<Organization>;
  PageInfo: ResolverTypeWrapper<PageInfo>;
  Project: ResolverTypeWrapper<Project>;
  ProjectAddress: ResolverTypeWrapper<ProjectAddress>;
  ProjectAddressUpdateInput: ProjectAddressUpdateInput;
  ProjectBrand: ResolverTypeWrapper<ProjectBrand>;
  ProjectBrandUpdateInput: ProjectBrandUpdateInput;
  ProjectConnection: ResolverTypeWrapper<ProjectConnection>;
  Int: ResolverTypeWrapper<Scalars['Int']['output']>;
  ProjectContactDetails: ResolverTypeWrapper<ProjectContactDetails>;
  ProjectContactDetailsUpdateInput: ProjectContactDetailsUpdateInput;
  ProjectCreateInput: ProjectCreateInput;
  ProjectCreatePayload: ResolverTypeWrapper<ProjectCreatePayload>;
  ProjectDefaults: ResolverTypeWrapper<ProjectDefaults>;
  ProjectDefaultsUpdateInput: ProjectDefaultsUpdateInput;
  ProjectDeletePayload: ResolverTypeWrapper<ProjectDeletePayload>;
  ProjectEdge: ResolverTypeWrapper<ProjectEdge>;
  ProjectLocaleOperationAction: ProjectLocaleOperationAction;
  ProjectLocaleOperationInput: ProjectLocaleOperationInput;
  ProjectMutation: ResolverTypeWrapper<ProjectMutation>;
  ProjectQuery: ResolverTypeWrapper<ProjectQuery>;
  ProjectSocialLink: ResolverTypeWrapper<ProjectSocialLink>;
  ProjectSocialLinkInput: ProjectSocialLinkInput;
  ProjectStatus: ProjectStatus;
  ProjectUpdateInput: ProjectUpdateInput;
  ProjectUpdateOperationResult: ResolverTypeWrapper<ProjectUpdateOperationResult>;
  ProjectUpdateOperationType: ProjectUpdateOperationType;
  ProjectUpdatePayload: ResolverTypeWrapper<ProjectUpdatePayload>;
  Query: ResolverTypeWrapper<{}>;
  URL: ResolverTypeWrapper<Scalars['URL']['output']>;
  UserError: ResolverTypeWrapper<ResolversInterfaceTypes<ResolversTypes>['UserError']>;
}>;

/** Mapping between all available schema types and the resolvers parents */
export type ResolversParentTypes = ResolversObject<{
  BigInt: Scalars['BigInt']['output'];
  DateTime: Scalars['DateTime']['output'];
  Decimal: Scalars['Decimal']['output'];
  Email: Scalars['Email']['output'];
  File: File;
  ID: Scalars['ID']['output'];
  GenericUserError: GenericUserError;
  String: Scalars['String']['output'];
  JSON: Scalars['JSON']['output'];
  Locale: Locale;
  Boolean: Scalars['Boolean']['output'];
  Membership: Membership;
  Mutation: {};
  Node: ResolversInterfaceTypes<ResolversParentTypes>['Node'];
  Organization: Organization;
  PageInfo: PageInfo;
  Project: Project;
  ProjectAddress: ProjectAddress;
  ProjectAddressUpdateInput: ProjectAddressUpdateInput;
  ProjectBrand: ProjectBrand;
  ProjectBrandUpdateInput: ProjectBrandUpdateInput;
  ProjectConnection: ProjectConnection;
  Int: Scalars['Int']['output'];
  ProjectContactDetails: ProjectContactDetails;
  ProjectContactDetailsUpdateInput: ProjectContactDetailsUpdateInput;
  ProjectCreateInput: ProjectCreateInput;
  ProjectCreatePayload: ProjectCreatePayload;
  ProjectDefaults: ProjectDefaults;
  ProjectDefaultsUpdateInput: ProjectDefaultsUpdateInput;
  ProjectDeletePayload: ProjectDeletePayload;
  ProjectEdge: ProjectEdge;
  ProjectLocaleOperationInput: ProjectLocaleOperationInput;
  ProjectMutation: ProjectMutation;
  ProjectQuery: ProjectQuery;
  ProjectSocialLink: ProjectSocialLink;
  ProjectSocialLinkInput: ProjectSocialLinkInput;
  ProjectUpdateInput: ProjectUpdateInput;
  ProjectUpdateOperationResult: ProjectUpdateOperationResult;
  ProjectUpdatePayload: ProjectUpdatePayload;
  Query: {};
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

export type FileResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['File'] = ResolversParentTypes['File']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['File']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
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

export type LocaleResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Locale'] = ResolversParentTypes['Locale']> = ResolversObject<{
  code?: Resolver<ResolversTypes['LocaleCode'], ParentType, ContextType>;
  isActive?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type LocaleCodeResolvers = EnumResolverSignature<{ ak?: any, am?: any, ar?: any, as?: any, az?: any, be?: any, bg?: any, bm?: any, bn?: any, bo?: any, br?: any, bs?: any, ca?: any, ce?: any, ckb?: any, cs?: any, cy?: any, da?: any, de?: any, dz?: any, ee?: any, el?: any, en?: any, eo?: any, es?: any, et?: any, eu?: any, fa?: any, ff?: any, fi?: any, fil?: any, fo?: any, fr?: any, fy?: any, ga?: any, gd?: any, gl?: any, gu?: any, gv?: any, ha?: any, he?: any, hi?: any, hr?: any, hu?: any, hy?: any, ia?: any, id?: any, ig?: any, ii?: any, is?: any, it?: any, ja?: any, jv?: any, ka?: any, ki?: any, kk?: any, kl?: any, km?: any, kn?: any, ko?: any, ks?: any, ku?: any, kw?: any, ky?: any, lb?: any, lg?: any, ln?: any, lo?: any, lt?: any, lu?: any, lv?: any, mg?: any, mi?: any, mk?: any, ml?: any, mn?: any, mr?: any, ms?: any, mt?: any, my?: any, nb?: any, nd?: any, ne?: any, nl?: any, nn?: any, no?: any, om?: any, or?: any, os?: any, pa?: any, pl?: any, ps?: any, pt_BR?: any, pt_PT?: any, qu?: any, rm?: any, rn?: any, ro?: any, ru?: any, rw?: any, sa?: any, sc?: any, sd?: any, se?: any, sg?: any, si?: any, sk?: any, sl?: any, sn?: any, so?: any, sq?: any, sr?: any, su?: any, sv?: any, sw?: any, ta?: any, te?: any, tg?: any, th?: any, ti?: any, tk?: any, to?: any, tr?: any, tt?: any, ug?: any, uk?: any, ur?: any, uz?: any, vi?: any, wo?: any, xh?: any, yi?: any, yo?: any, zh_CN?: any, zh_TW?: any, zu?: any }, ResolversTypes['LocaleCode']>;

export type MembershipResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Membership'] = ResolversParentTypes['Membership']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['Membership']>, { __typename: 'Membership' } & GraphQLRecursivePick<ParentType, {"domain":true,"organizationId":true}>, ContextType>;
  domain?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  organizationId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type MutationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Mutation'] = ResolversParentTypes['Mutation']> = ResolversObject<{
  projectMutation?: Resolver<ResolversTypes['ProjectMutation'], ParentType, ContextType>;
}>;

export type NodeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Node'] = ResolversParentTypes['Node']> = ResolversObject<{
  __resolveType: TypeResolveFn<'Project', ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
}>;

export type OrganizationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Organization'] = ResolversParentTypes['Organization']> = ResolversObject<{
  __resolveReference?: ReferenceResolver<Maybe<ResolversTypes['Organization']>, { __typename: 'Organization' } & GraphQLRecursivePick<ParentType, {"id":true}>, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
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
  address?: Resolver<Maybe<ResolversTypes['ProjectAddress']>, ParentType, ContextType>;
  brand?: Resolver<ResolversTypes['ProjectBrand'], ParentType, ContextType>;
  contactDetails?: Resolver<ResolversTypes['ProjectContactDetails'], ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  defaultLocale?: Resolver<ResolversTypes['LocaleCode'], ParentType, ContextType>;
  defaults?: Resolver<ResolversTypes['ProjectDefaults'], ParentType, ContextType>;
  displayName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  email?: Resolver<Maybe<ResolversTypes['Email']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  languageSettings?: Resolver<Array<ResolversTypes['Locale']>, ParentType, ContextType>;
  locales?: Resolver<Array<ResolversTypes['LocaleCode']>, ParentType, ContextType>;
  membership?: Resolver<ResolversTypes['Membership'], ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  organization?: Resolver<Maybe<ResolversTypes['Organization']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['ProjectStatus'], ParentType, ContextType>;
  timezone?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  updatedAt?: Resolver<ResolversTypes['DateTime'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectAddressResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectAddress'] = ResolversParentTypes['ProjectAddress']> = ResolversObject<{
  addressLine1?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  addressLine2?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  administrativeArea?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  city?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  companyName?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  countryCode?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  postalCode?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectBrandResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectBrand'] = ResolversParentTypes['ProjectBrand']> = ResolversObject<{
  coverImage?: Resolver<Maybe<ResolversTypes['File']>, ParentType, ContextType>;
  defaultLogo?: Resolver<Maybe<ResolversTypes['File']>, ParentType, ContextType>;
  primaryColor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  secondaryColor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  shortDescription?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  slogan?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  socialLinks?: Resolver<Array<ResolversTypes['ProjectSocialLink']>, ParentType, ContextType>;
  squareLogo?: Resolver<Maybe<ResolversTypes['File']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectConnectionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectConnection'] = ResolversParentTypes['ProjectConnection']> = ResolversObject<{
  edges?: Resolver<Array<ResolversTypes['ProjectEdge']>, ParentType, ContextType>;
  pageInfo?: Resolver<ResolversTypes['PageInfo'], ParentType, ContextType>;
  totalCount?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectContactDetailsResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectContactDetails'] = ResolversParentTypes['ProjectContactDetails']> = ResolversObject<{
  email?: Resolver<Maybe<ResolversTypes['Email']>, ParentType, ContextType>;
  name?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  phoneNumbers?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  slug?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectCreatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectCreatePayload'] = ResolversParentTypes['ProjectCreatePayload']> = ResolversObject<{
  project?: Resolver<Maybe<ResolversTypes['Project']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectDefaultsResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectDefaults'] = ResolversParentTypes['ProjectDefaults']> = ResolversObject<{
  timezone?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectDeletePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectDeletePayload'] = ResolversParentTypes['ProjectDeletePayload']> = ResolversObject<{
  deletedProjectId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectEdgeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectEdge'] = ResolversParentTypes['ProjectEdge']> = ResolversObject<{
  cursor?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  node?: Resolver<ResolversTypes['Project'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectMutationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectMutation'] = ResolversParentTypes['ProjectMutation']> = ResolversObject<{
  projectCreate?: Resolver<ResolversTypes['ProjectCreatePayload'], ParentType, ContextType, RequireFields<ProjectMutationProjectCreateArgs, 'input'>>;
  projectDelete?: Resolver<ResolversTypes['ProjectDeletePayload'], ParentType, ContextType, RequireFields<ProjectMutationProjectDeleteArgs, 'projectId'>>;
  projectUpdate?: Resolver<ResolversTypes['ProjectUpdatePayload'], ParentType, ContextType, RequireFields<ProjectMutationProjectUpdateArgs, 'operations' | 'projectId'>>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectQueryResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectQuery'] = ResolversParentTypes['ProjectQuery']> = ResolversObject<{
  currentProject?: Resolver<Maybe<ResolversTypes['Project']>, ParentType, ContextType>;
  projects?: Resolver<ResolversTypes['ProjectConnection'], ParentType, ContextType, RequireFields<ProjectQueryProjectsArgs, 'organizationId'>>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectSocialLinkResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectSocialLink'] = ResolversParentTypes['ProjectSocialLink']> = ResolversObject<{
  platform?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  url?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectUpdateOperationResultResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectUpdateOperationResult'] = ResolversParentTypes['ProjectUpdateOperationResult']> = ResolversObject<{
  applied?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  entityId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  errors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  type?: Resolver<ResolversTypes['ProjectUpdateOperationType'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type ProjectUpdatePayloadResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['ProjectUpdatePayload'] = ResolversParentTypes['ProjectUpdatePayload']> = ResolversObject<{
  operationResults?: Resolver<Array<ResolversTypes['ProjectUpdateOperationResult']>, ParentType, ContextType>;
  project?: Resolver<Maybe<ResolversTypes['Project']>, ParentType, ContextType>;
  userErrors?: Resolver<Array<ResolversTypes['GenericUserError']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type QueryResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Query'] = ResolversParentTypes['Query']> = ResolversObject<{
  projectQuery?: Resolver<ResolversTypes['ProjectQuery'], ParentType, ContextType>;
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
  File?: FileResolvers<ContextType>;
  GenericUserError?: GenericUserErrorResolvers<ContextType>;
  JSON?: GraphQLScalarType;
  Locale?: LocaleResolvers<ContextType>;
  LocaleCode?: LocaleCodeResolvers;
  Membership?: MembershipResolvers<ContextType>;
  Mutation?: MutationResolvers<ContextType>;
  Node?: NodeResolvers<ContextType>;
  Organization?: OrganizationResolvers<ContextType>;
  PageInfo?: PageInfoResolvers<ContextType>;
  Project?: ProjectResolvers<ContextType>;
  ProjectAddress?: ProjectAddressResolvers<ContextType>;
  ProjectBrand?: ProjectBrandResolvers<ContextType>;
  ProjectConnection?: ProjectConnectionResolvers<ContextType>;
  ProjectContactDetails?: ProjectContactDetailsResolvers<ContextType>;
  ProjectCreatePayload?: ProjectCreatePayloadResolvers<ContextType>;
  ProjectDefaults?: ProjectDefaultsResolvers<ContextType>;
  ProjectDeletePayload?: ProjectDeletePayloadResolvers<ContextType>;
  ProjectEdge?: ProjectEdgeResolvers<ContextType>;
  ProjectMutation?: ProjectMutationResolvers<ContextType>;
  ProjectQuery?: ProjectQueryResolvers<ContextType>;
  ProjectSocialLink?: ProjectSocialLinkResolvers<ContextType>;
  ProjectUpdateOperationResult?: ProjectUpdateOperationResultResolvers<ContextType>;
  ProjectUpdatePayload?: ProjectUpdatePayloadResolvers<ContextType>;
  Query?: QueryResolvers<ContextType>;
  URL?: GraphQLScalarType;
  UserError?: UserErrorResolvers<ContextType>;
}>;

