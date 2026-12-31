import { LocaleCode } from '@zaytra/reference-data';
import type { GraphQLResolveInfo, GraphQLScalarType, GraphQLScalarTypeConfig } from 'graphql';
import type { ServiceContext } from '#service';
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
  _FieldSet: { input: string; output: string; }
};

export type BillingAccount = {
  __typename?: 'BillingAccount';
  awaitingDelivery: Scalars['Boolean']['output'];
  checkoutMismatch: Scalars['Boolean']['output'];
  connected: Scalars['Boolean']['output'];
  credits: Scalars['String']['output'];
  email: Maybe<Scalars['String']['output']>;
  /** When the configured overdue action takes effect. */
  graceEndsAt: Maybe<Scalars['String']['output']>;
  needsReview: Scalars['Boolean']['output'];
  overdue: Scalars['Boolean']['output'];
  overdueSince: Maybe<Scalars['String']['output']>;
  ownerName: Maybe<Scalars['String']['output']>;
  plans: Array<BillingPlan>;
  platform: Scalars['String']['output'];
  provider: Scalars['String']['output'];
  /** The name of the provider to show to the owner. */
  providerName: Scalars['String']['output'];
  purchases: Array<BillingPurchase>;
  sandbox: Scalars['Boolean']['output'];
  subscriptions: Array<BillingSubscription>;
  syncedAt: Maybe<Scalars['String']['output']>;
  /** The provider needs another billing email for each organization. */
  uniqueEmail: Scalars['Boolean']['output'];
};

export enum BillingCheckoutStatus {
  Canceled = 'CANCELED',
  Failed = 'FAILED',
  Pending = 'PENDING',
  Success = 'SUCCESS'
}

export type BillingDebt = {
  __typename?: 'BillingDebt';
  amount: Scalars['String']['output'];
  createdAt: Scalars['String']['output'];
  currency: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  url: Maybe<Scalars['String']['output']>;
};

export type BillingOffer = {
  __typename?: 'BillingOffer';
  description: Maybe<Scalars['String']['output']>;
  featured: Scalars['Boolean']['output'];
  features: Array<Scalars['String']['output']>;
  perSeat: Scalars['Boolean']['output'];
  price: Scalars['String']['output'];
  /** Units a checkout would charge now. The quote is the price of one unit. */
  quantity: Scalars['Int']['output'];
  quote: Maybe<BillingQuote>;
};

export type BillingPendingCheckout = {
  __typename?: 'BillingPendingCheckout';
  createdAt: Scalars['String']['output'];
  price: Scalars['String']['output'];
  quantity: Scalars['Int']['output'];
  requestId: Scalars['ID']['output'];
  session: BillingSession;
};

export type BillingPlan = {
  __typename?: 'BillingPlan';
  availableForCheckout: Scalars['Boolean']['output'];
  kind: Scalars['String']['output'];
  label: Scalars['String']['output'];
  perSeat: Scalars['Boolean']['output'];
  price: Scalars['String']['output'];
  /** Rank of a subscription plan. A change to a higher rank is an upgrade. Null for credits. */
  priority: Maybe<Scalars['Int']['output']>;
};

export type BillingPlanChange = {
  __typename?: 'BillingPlanChange';
  effectiveAt: Maybe<Scalars['String']['output']>;
  status: BillingPlanChangeStatus;
  url: Maybe<Scalars['String']['output']>;
};

export enum BillingPlanChangeStatus {
  /** The plan is current now and its difference is paid. */
  Applied = 'APPLIED',
  /** The payment was declined and the current plan stays. */
  Failed = 'FAILED',
  /** The current plan stays until the invoice at url is paid. */
  Pending = 'PENDING',
  /** The new plan starts at effectiveAt. */
  Scheduled = 'SCHEDULED'
}

export type BillingPurchase = {
  __typename?: 'BillingPurchase';
  amount: Scalars['String']['output'];
  currency: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  lines: Array<BillingPurchaseLine>;
  paidAt: Maybe<Scalars['String']['output']>;
  refunded: Scalars['String']['output'];
};

export type BillingPurchaseLine = {
  __typename?: 'BillingPurchaseLine';
  label: Maybe<Scalars['String']['output']>;
  price: Scalars['String']['output'];
  quantity: Scalars['Int']['output'];
};

export type BillingQuote = {
  __typename?: 'BillingQuote';
  amount: Scalars['String']['output'];
  currency: Scalars['String']['output'];
  frequency: Maybe<Scalars['Int']['output']>;
  interval: Maybe<Scalars['String']['output']>;
};

export type BillingScheduledChange = {
  __typename?: 'BillingScheduledChange';
  at: Scalars['String']['output'];
  /** False when the provider no longer sells the current price, so the change cannot be removed. */
  canKeep: Scalars['Boolean']['output'];
  /** Null when the subscription ends. */
  price: Maybe<Scalars['String']['output']>;
};

export type BillingSession = {
  __typename?: 'BillingSession';
  checkoutId: Maybe<Scalars['ID']['output']>;
  clientToken: Maybe<Scalars['String']['output']>;
  sandbox: Maybe<Scalars['Boolean']['output']>;
  transactionId: Maybe<Scalars['String']['output']>;
  url: Maybe<Scalars['String']['output']>;
};

export type BillingSubscription = {
  __typename?: 'BillingSubscription';
  cancelAtEnd: Scalars['Boolean']['output'];
  endsAt: Maybe<Scalars['String']['output']>;
  id: Scalars['ID']['output'];
  prices: Array<Scalars['String']['output']>;
  quantity: Scalars['Int']['output'];
  scheduled: Maybe<BillingScheduledChange>;
  status: Scalars['String']['output'];
  unpaidUpgrade: Maybe<BillingUnpaidUpgrade>;
};

/** An upgrade that starts once its invoice is paid. */
export type BillingUnpaidUpgrade = {
  __typename?: 'BillingUnpaidUpgrade';
  /** Pass it to billingInvoice for a link to pay. */
  invoice: Scalars['ID']['output'];
  price: Scalars['String']['output'];
};

export { LocaleCode };

export type Mutation = {
  __typename?: 'Mutation';
  billingCheckout: BillingSession;
  /**
   * Move the active subscription to another price. A higher plan charges the difference for the current
   * period and starts once it is paid. Without a price the subscription ends with the paid period.
   */
  billingPlanChange: BillingPlanChange;
  /** Remove a scheduled plan change. Returns false when nothing was scheduled. */
  billingPlanKeep: Scalars['Boolean']['output'];
  billingPortal: BillingSession;
  billingRefresh: Scalars['Boolean']['output'];
};


export type MutationBillingCheckoutArgs = {
  billingEmail?: InputMaybe<Scalars['String']['input']>;
  expectedQuantity?: InputMaybe<Scalars['Int']['input']>;
  orgName?: InputMaybe<Scalars['String']['input']>;
  price: Scalars['String']['input'];
  requestId: Scalars['ID']['input'];
  returnTo?: InputMaybe<Scalars['String']['input']>;
};


export type MutationBillingPlanChangeArgs = {
  price?: InputMaybe<Scalars['String']['input']>;
  requestId: Scalars['ID']['input'];
};


export type MutationBillingPlanKeepArgs = {
  requestId: Scalars['ID']['input'];
};


export type MutationBillingPortalArgs = {
  orgName?: InputMaybe<Scalars['String']['input']>;
  returnTo?: InputMaybe<Scalars['String']['input']>;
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
  billingAccount: Maybe<BillingAccount>;
  billingCheckoutResult: BillingCheckoutStatus;
  /** Overdue invoices with links to pay them at the provider. */
  billingDebts: Array<BillingDebt>;
  /** A fresh provider link to the invoice of a purchase or of an unpaid upgrade. */
  billingInvoice: Maybe<Scalars['String']['output']>;
  /** The current owner's latest checkout that can still be paid. */
  billingPendingCheckout: Maybe<BillingPendingCheckout>;
  billingPricing: Array<BillingOffer>;
};


export type QueryBillingCheckoutResultArgs = {
  checkoutId: Scalars['ID']['input'];
  price: Scalars['String']['input'];
  requestId: Scalars['ID']['input'];
};


export type QueryBillingInvoiceArgs = {
  purchaseId: Scalars['ID']['input'];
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
  UserError: never;
}>;

/** Mapping between all available schema types and the resolvers types */
export type ResolversTypes = ResolversObject<{
  BigInt: ResolverTypeWrapper<Scalars['BigInt']['output']>;
  BillingAccount: ResolverTypeWrapper<BillingAccount>;
  Boolean: ResolverTypeWrapper<Scalars['Boolean']['output']>;
  String: ResolverTypeWrapper<Scalars['String']['output']>;
  BillingCheckoutStatus: BillingCheckoutStatus;
  BillingDebt: ResolverTypeWrapper<BillingDebt>;
  ID: ResolverTypeWrapper<Scalars['ID']['output']>;
  BillingOffer: ResolverTypeWrapper<BillingOffer>;
  Int: ResolverTypeWrapper<Scalars['Int']['output']>;
  BillingPendingCheckout: ResolverTypeWrapper<BillingPendingCheckout>;
  BillingPlan: ResolverTypeWrapper<BillingPlan>;
  BillingPlanChange: ResolverTypeWrapper<BillingPlanChange>;
  BillingPlanChangeStatus: BillingPlanChangeStatus;
  BillingPurchase: ResolverTypeWrapper<BillingPurchase>;
  BillingPurchaseLine: ResolverTypeWrapper<BillingPurchaseLine>;
  BillingQuote: ResolverTypeWrapper<BillingQuote>;
  BillingScheduledChange: ResolverTypeWrapper<BillingScheduledChange>;
  BillingSession: ResolverTypeWrapper<BillingSession>;
  BillingSubscription: ResolverTypeWrapper<BillingSubscription>;
  BillingUnpaidUpgrade: ResolverTypeWrapper<BillingUnpaidUpgrade>;
  CalendarDate: ResolverTypeWrapper<Scalars['CalendarDate']['output']>;
  DateTime: ResolverTypeWrapper<Scalars['DateTime']['output']>;
  Decimal: ResolverTypeWrapper<Scalars['Decimal']['output']>;
  Email: ResolverTypeWrapper<Scalars['Email']['output']>;
  JSON: ResolverTypeWrapper<Scalars['JSON']['output']>;
  LocalDateTime: ResolverTypeWrapper<Scalars['LocalDateTime']['output']>;
  LocaleCode: LocaleCode;
  Mutation: ResolverTypeWrapper<{}>;
  Node: ResolverTypeWrapper<ResolversInterfaceTypes<ResolversTypes>['Node']>;
  PageInfo: ResolverTypeWrapper<PageInfo>;
  Query: ResolverTypeWrapper<{}>;
  URL: ResolverTypeWrapper<Scalars['URL']['output']>;
  UserError: ResolverTypeWrapper<ResolversInterfaceTypes<ResolversTypes>['UserError']>;
}>;

/** Mapping between all available schema types and the resolvers parents */
export type ResolversParentTypes = ResolversObject<{
  BigInt: Scalars['BigInt']['output'];
  BillingAccount: BillingAccount;
  Boolean: Scalars['Boolean']['output'];
  String: Scalars['String']['output'];
  BillingDebt: BillingDebt;
  ID: Scalars['ID']['output'];
  BillingOffer: BillingOffer;
  Int: Scalars['Int']['output'];
  BillingPendingCheckout: BillingPendingCheckout;
  BillingPlan: BillingPlan;
  BillingPlanChange: BillingPlanChange;
  BillingPurchase: BillingPurchase;
  BillingPurchaseLine: BillingPurchaseLine;
  BillingQuote: BillingQuote;
  BillingScheduledChange: BillingScheduledChange;
  BillingSession: BillingSession;
  BillingSubscription: BillingSubscription;
  BillingUnpaidUpgrade: BillingUnpaidUpgrade;
  CalendarDate: Scalars['CalendarDate']['output'];
  DateTime: Scalars['DateTime']['output'];
  Decimal: Scalars['Decimal']['output'];
  Email: Scalars['Email']['output'];
  JSON: Scalars['JSON']['output'];
  LocalDateTime: Scalars['LocalDateTime']['output'];
  Mutation: {};
  Node: ResolversInterfaceTypes<ResolversParentTypes>['Node'];
  PageInfo: PageInfo;
  Query: {};
  URL: Scalars['URL']['output'];
  UserError: ResolversInterfaceTypes<ResolversParentTypes>['UserError'];
}>;

export interface BigIntScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['BigInt'], any> {
  name: 'BigInt';
}

export type BillingAccountResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['BillingAccount'] = ResolversParentTypes['BillingAccount']> = ResolversObject<{
  awaitingDelivery?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  checkoutMismatch?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  connected?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  credits?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  email?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  graceEndsAt?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  needsReview?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  overdue?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  overdueSince?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  ownerName?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  plans?: Resolver<Array<ResolversTypes['BillingPlan']>, ParentType, ContextType>;
  platform?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  provider?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  providerName?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  purchases?: Resolver<Array<ResolversTypes['BillingPurchase']>, ParentType, ContextType>;
  sandbox?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  subscriptions?: Resolver<Array<ResolversTypes['BillingSubscription']>, ParentType, ContextType>;
  syncedAt?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  uniqueEmail?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type BillingDebtResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['BillingDebt'] = ResolversParentTypes['BillingDebt']> = ResolversObject<{
  amount?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  createdAt?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  currency?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  url?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type BillingOfferResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['BillingOffer'] = ResolversParentTypes['BillingOffer']> = ResolversObject<{
  description?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  featured?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  features?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  perSeat?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  price?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  quantity?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  quote?: Resolver<Maybe<ResolversTypes['BillingQuote']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type BillingPendingCheckoutResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['BillingPendingCheckout'] = ResolversParentTypes['BillingPendingCheckout']> = ResolversObject<{
  createdAt?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  price?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  quantity?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  requestId?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  session?: Resolver<ResolversTypes['BillingSession'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type BillingPlanResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['BillingPlan'] = ResolversParentTypes['BillingPlan']> = ResolversObject<{
  availableForCheckout?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  kind?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  label?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  perSeat?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  price?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  priority?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type BillingPlanChangeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['BillingPlanChange'] = ResolversParentTypes['BillingPlanChange']> = ResolversObject<{
  effectiveAt?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['BillingPlanChangeStatus'], ParentType, ContextType>;
  url?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type BillingPurchaseResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['BillingPurchase'] = ResolversParentTypes['BillingPurchase']> = ResolversObject<{
  amount?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  currency?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  lines?: Resolver<Array<ResolversTypes['BillingPurchaseLine']>, ParentType, ContextType>;
  paidAt?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  refunded?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type BillingPurchaseLineResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['BillingPurchaseLine'] = ResolversParentTypes['BillingPurchaseLine']> = ResolversObject<{
  label?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  price?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  quantity?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type BillingQuoteResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['BillingQuote'] = ResolversParentTypes['BillingQuote']> = ResolversObject<{
  amount?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  currency?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  frequency?: Resolver<Maybe<ResolversTypes['Int']>, ParentType, ContextType>;
  interval?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type BillingScheduledChangeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['BillingScheduledChange'] = ResolversParentTypes['BillingScheduledChange']> = ResolversObject<{
  at?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  canKeep?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  price?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type BillingSessionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['BillingSession'] = ResolversParentTypes['BillingSession']> = ResolversObject<{
  checkoutId?: Resolver<Maybe<ResolversTypes['ID']>, ParentType, ContextType>;
  clientToken?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  sandbox?: Resolver<Maybe<ResolversTypes['Boolean']>, ParentType, ContextType>;
  transactionId?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  url?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type BillingSubscriptionResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['BillingSubscription'] = ResolversParentTypes['BillingSubscription']> = ResolversObject<{
  cancelAtEnd?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
  endsAt?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  id?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  prices?: Resolver<Array<ResolversTypes['String']>, ParentType, ContextType>;
  quantity?: Resolver<ResolversTypes['Int'], ParentType, ContextType>;
  scheduled?: Resolver<Maybe<ResolversTypes['BillingScheduledChange']>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  unpaidUpgrade?: Resolver<Maybe<ResolversTypes['BillingUnpaidUpgrade']>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type BillingUnpaidUpgradeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['BillingUnpaidUpgrade'] = ResolversParentTypes['BillingUnpaidUpgrade']> = ResolversObject<{
  invoice?: Resolver<ResolversTypes['ID'], ParentType, ContextType>;
  price?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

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

export interface JsonScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['JSON'], any> {
  name: 'JSON';
}

export interface LocalDateTimeScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['LocalDateTime'], any> {
  name: 'LocalDateTime';
}

export type LocaleCodeResolvers = EnumResolverSignature<{ ak?: any, am?: any, ar?: any, as?: any, az?: any, be?: any, bg?: any, bm?: any, bn?: any, bo?: any, br?: any, bs?: any, ca?: any, ce?: any, ckb?: any, cs?: any, cy?: any, da?: any, de?: any, dz?: any, ee?: any, el?: any, en?: any, eo?: any, es?: any, et?: any, eu?: any, fa?: any, ff?: any, fi?: any, fil?: any, fo?: any, fr?: any, fy?: any, ga?: any, gd?: any, gl?: any, gu?: any, gv?: any, ha?: any, he?: any, hi?: any, hr?: any, hu?: any, hy?: any, ia?: any, id?: any, ig?: any, ii?: any, is?: any, it?: any, ja?: any, jv?: any, ka?: any, ki?: any, kk?: any, kl?: any, km?: any, kn?: any, ko?: any, ks?: any, ku?: any, kw?: any, ky?: any, lb?: any, lg?: any, ln?: any, lo?: any, lt?: any, lu?: any, lv?: any, mg?: any, mi?: any, mk?: any, ml?: any, mn?: any, mr?: any, ms?: any, mt?: any, my?: any, nb?: any, nd?: any, ne?: any, nl?: any, nn?: any, no?: any, om?: any, or?: any, os?: any, pa?: any, pl?: any, ps?: any, pt_BR?: any, pt_PT?: any, qu?: any, rm?: any, rn?: any, ro?: any, ru?: any, rw?: any, sa?: any, sc?: any, sd?: any, se?: any, sg?: any, si?: any, sk?: any, sl?: any, sn?: any, so?: any, sq?: any, sr?: any, su?: any, sv?: any, sw?: any, ta?: any, te?: any, tg?: any, th?: any, ti?: any, tk?: any, to?: any, tr?: any, tt?: any, ug?: any, uk?: any, ur?: any, uz?: any, vi?: any, wo?: any, xh?: any, yi?: any, yo?: any, zh_CN?: any, zh_TW?: any, zu?: any }, ResolversTypes['LocaleCode']>;

export type MutationResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Mutation'] = ResolversParentTypes['Mutation']> = ResolversObject<{
  billingCheckout?: Resolver<ResolversTypes['BillingSession'], ParentType, ContextType, RequireFields<MutationBillingCheckoutArgs, 'price' | 'requestId'>>;
  billingPlanChange?: Resolver<ResolversTypes['BillingPlanChange'], ParentType, ContextType, RequireFields<MutationBillingPlanChangeArgs, 'requestId'>>;
  billingPlanKeep?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType, RequireFields<MutationBillingPlanKeepArgs, 'requestId'>>;
  billingPortal?: Resolver<ResolversTypes['BillingSession'], ParentType, ContextType, Partial<MutationBillingPortalArgs>>;
  billingRefresh?: Resolver<ResolversTypes['Boolean'], ParentType, ContextType>;
}>;

export type NodeResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['Node'] = ResolversParentTypes['Node']> = ResolversObject<{
  __resolveType: TypeResolveFn<null, ParentType, ContextType>;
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
  billingAccount?: Resolver<Maybe<ResolversTypes['BillingAccount']>, ParentType, ContextType>;
  billingCheckoutResult?: Resolver<ResolversTypes['BillingCheckoutStatus'], ParentType, ContextType, RequireFields<QueryBillingCheckoutResultArgs, 'checkoutId' | 'price' | 'requestId'>>;
  billingDebts?: Resolver<Array<ResolversTypes['BillingDebt']>, ParentType, ContextType>;
  billingInvoice?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType, RequireFields<QueryBillingInvoiceArgs, 'purchaseId'>>;
  billingPendingCheckout?: Resolver<Maybe<ResolversTypes['BillingPendingCheckout']>, ParentType, ContextType>;
  billingPricing?: Resolver<Array<ResolversTypes['BillingOffer']>, ParentType, ContextType>;
}>;

export interface UrlScalarConfig extends GraphQLScalarTypeConfig<ResolversTypes['URL'], any> {
  name: 'URL';
}

export type UserErrorResolvers<ContextType = ServiceContext, ParentType extends ResolversParentTypes['UserError'] = ResolversParentTypes['UserError']> = ResolversObject<{
  __resolveType: TypeResolveFn<null, ParentType, ContextType>;
  code?: Resolver<Maybe<ResolversTypes['String']>, ParentType, ContextType>;
  field?: Resolver<Maybe<Array<ResolversTypes['String']>>, ParentType, ContextType>;
  message?: Resolver<ResolversTypes['String'], ParentType, ContextType>;
}>;

export type Resolvers<ContextType = ServiceContext> = ResolversObject<{
  BigInt?: GraphQLScalarType;
  BillingAccount?: BillingAccountResolvers<ContextType>;
  BillingDebt?: BillingDebtResolvers<ContextType>;
  BillingOffer?: BillingOfferResolvers<ContextType>;
  BillingPendingCheckout?: BillingPendingCheckoutResolvers<ContextType>;
  BillingPlan?: BillingPlanResolvers<ContextType>;
  BillingPlanChange?: BillingPlanChangeResolvers<ContextType>;
  BillingPurchase?: BillingPurchaseResolvers<ContextType>;
  BillingPurchaseLine?: BillingPurchaseLineResolvers<ContextType>;
  BillingQuote?: BillingQuoteResolvers<ContextType>;
  BillingScheduledChange?: BillingScheduledChangeResolvers<ContextType>;
  BillingSession?: BillingSessionResolvers<ContextType>;
  BillingSubscription?: BillingSubscriptionResolvers<ContextType>;
  BillingUnpaidUpgrade?: BillingUnpaidUpgradeResolvers<ContextType>;
  CalendarDate?: GraphQLScalarType;
  DateTime?: GraphQLScalarType;
  Decimal?: GraphQLScalarType;
  Email?: GraphQLScalarType;
  JSON?: GraphQLScalarType;
  LocalDateTime?: GraphQLScalarType;
  LocaleCode?: LocaleCodeResolvers;
  Mutation?: MutationResolvers<ContextType>;
  Node?: NodeResolvers<ContextType>;
  PageInfo?: PageInfoResolvers<ContextType>;
  Query?: QueryResolvers<ContextType>;
  URL?: GraphQLScalarType;
  UserError?: UserErrorResolvers<ContextType>;
}>;

