import { TypedDocumentNode as DocumentNode } from "@graphql-typed-document-node/core";
export type Maybe<T> = T | null;
export type InputMaybe<T> = Maybe<T>;
export type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
export type MakeOptional<T, K extends keyof T> = Omit<T, K> & { [SubKey in K]?: Maybe<T[SubKey]> };
export type MakeMaybe<T, K extends keyof T> = Omit<T, K> & { [SubKey in K]: Maybe<T[SubKey]> };
export type MakeEmpty<T extends { [key: string]: unknown }, K extends keyof T> = {
  [_ in K]?: never;
};
export type Incremental<T> =
  T | { [P in keyof T]?: P extends " $fragmentName" | "__typename" ? T[P] : never };
/** All built-in and custom scalars, mapped to their actual values */
export type Scalars = {
  ID: { input: string; output: string };
  String: { input: string; output: string };
  Boolean: { input: boolean; output: boolean };
  Int: { input: number; output: number };
  Float: { input: number; output: number };
};

export type BillingAccount = {
  __typename?: "BillingAccount";
  awaitingDelivery: Scalars["Boolean"]["output"];
  checkoutMismatch: Scalars["Boolean"]["output"];
  connected: Scalars["Boolean"]["output"];
  credits: Scalars["String"]["output"];
  email?: Maybe<Scalars["String"]["output"]>;
  /** When the configured overdue action takes effect. */
  graceEndsAt?: Maybe<Scalars["String"]["output"]>;
  needsReview: Scalars["Boolean"]["output"];
  overdue: Scalars["Boolean"]["output"];
  overdueSince?: Maybe<Scalars["String"]["output"]>;
  ownerName?: Maybe<Scalars["String"]["output"]>;
  plans: Array<BillingPlan>;
  platform: Scalars["String"]["output"];
  provider: Scalars["String"]["output"];
  /** The name of the provider to show to the owner. */
  providerName: Scalars["String"]["output"];
  purchases: Array<BillingPurchase>;
  sandbox: Scalars["Boolean"]["output"];
  subscriptions: Array<BillingSubscription>;
  syncedAt?: Maybe<Scalars["String"]["output"]>;
  /** The provider needs another billing email for each organization. */
  uniqueEmail: Scalars["Boolean"]["output"];
};

export type BillingCheckoutStatus = "CANCELED" | "FAILED" | "PENDING" | "SUCCESS";

export type BillingDebt = {
  __typename?: "BillingDebt";
  amount: Scalars["String"]["output"];
  createdAt: Scalars["String"]["output"];
  currency: Scalars["String"]["output"];
  id: Scalars["ID"]["output"];
  url?: Maybe<Scalars["String"]["output"]>;
};

export type BillingOffer = {
  __typename?: "BillingOffer";
  description?: Maybe<Scalars["String"]["output"]>;
  featured: Scalars["Boolean"]["output"];
  features: Array<Scalars["String"]["output"]>;
  perSeat: Scalars["Boolean"]["output"];
  price: Scalars["String"]["output"];
  /** Units a checkout would charge now. The quote is the price of one unit. */
  quantity: Scalars["Int"]["output"];
  quote?: Maybe<BillingQuote>;
};

export type BillingPendingCheckout = {
  __typename?: "BillingPendingCheckout";
  createdAt: Scalars["String"]["output"];
  price: Scalars["String"]["output"];
  quantity: Scalars["Int"]["output"];
  requestId: Scalars["ID"]["output"];
  session: BillingSession;
};

export type BillingPlan = {
  __typename?: "BillingPlan";
  availableForCheckout: Scalars["Boolean"]["output"];
  kind: Scalars["String"]["output"];
  label: Scalars["String"]["output"];
  perSeat: Scalars["Boolean"]["output"];
  price: Scalars["String"]["output"];
  /** Rank of a subscription plan. A change to a higher rank is an upgrade. Null for credits. */
  priority?: Maybe<Scalars["Int"]["output"]>;
};

export type BillingPlanChange = {
  __typename?: "BillingPlanChange";
  effectiveAt?: Maybe<Scalars["String"]["output"]>;
  status: BillingPlanChangeStatus;
  url?: Maybe<Scalars["String"]["output"]>;
};

export type BillingPlanChangeStatus =
  /** The plan is current now and its difference is paid. */
  | "APPLIED"
  /** The payment was declined and the current plan stays. */
  | "FAILED"
  /** The current plan stays until the invoice at url is paid. */
  | "PENDING"
  /** The new plan starts at effectiveAt. */
  | "SCHEDULED";

export type BillingPurchase = {
  __typename?: "BillingPurchase";
  amount: Scalars["String"]["output"];
  currency: Scalars["String"]["output"];
  id: Scalars["ID"]["output"];
  lines: Array<BillingPurchaseLine>;
  paidAt?: Maybe<Scalars["String"]["output"]>;
  refunded: Scalars["String"]["output"];
};

export type BillingPurchaseLine = {
  __typename?: "BillingPurchaseLine";
  label?: Maybe<Scalars["String"]["output"]>;
  price: Scalars["String"]["output"];
  quantity: Scalars["Int"]["output"];
};

export type BillingQuote = {
  __typename?: "BillingQuote";
  amount: Scalars["String"]["output"];
  currency: Scalars["String"]["output"];
  frequency?: Maybe<Scalars["Int"]["output"]>;
  interval?: Maybe<Scalars["String"]["output"]>;
};

export type BillingScheduledChange = {
  __typename?: "BillingScheduledChange";
  at: Scalars["String"]["output"];
  /** False when the provider no longer sells the current price, so the change cannot be removed. */
  canKeep: Scalars["Boolean"]["output"];
  /** Null when the subscription ends. */
  price?: Maybe<Scalars["String"]["output"]>;
};

export type BillingSession = {
  __typename?: "BillingSession";
  checkoutId?: Maybe<Scalars["ID"]["output"]>;
  clientToken?: Maybe<Scalars["String"]["output"]>;
  sandbox?: Maybe<Scalars["Boolean"]["output"]>;
  transactionId?: Maybe<Scalars["String"]["output"]>;
  url?: Maybe<Scalars["String"]["output"]>;
};

export type BillingSubscription = {
  __typename?: "BillingSubscription";
  cancelAtEnd: Scalars["Boolean"]["output"];
  endsAt?: Maybe<Scalars["String"]["output"]>;
  id: Scalars["ID"]["output"];
  prices: Array<Scalars["String"]["output"]>;
  quantity: Scalars["Int"]["output"];
  scheduled?: Maybe<BillingScheduledChange>;
  status: Scalars["String"]["output"];
  unpaidUpgrade?: Maybe<BillingUnpaidUpgrade>;
};

/** An upgrade that starts once its invoice is paid. */
export type BillingUnpaidUpgrade = {
  __typename?: "BillingUnpaidUpgrade";
  /** Pass it to billingInvoice for a link to pay. */
  invoice: Scalars["ID"]["output"];
  price: Scalars["String"]["output"];
};

export type Mutation = {
  __typename?: "Mutation";
  billingCheckout: BillingSession;
  /**
   * Move the active subscription to another price. A higher plan charges the difference for the current
   * period and starts once it is paid. Without a price the subscription ends with the paid period.
   */
  billingPlanChange: BillingPlanChange;
  /** Remove a scheduled plan change. Returns false when nothing was scheduled. */
  billingPlanKeep: Scalars["Boolean"]["output"];
  billingPortal: BillingSession;
  billingRefresh: Scalars["Boolean"]["output"];
};

export type MutationBillingCheckoutArgs = {
  billingEmail?: InputMaybe<Scalars["String"]["input"]>;
  expectedQuantity?: InputMaybe<Scalars["Int"]["input"]>;
  orgName?: InputMaybe<Scalars["String"]["input"]>;
  price: Scalars["String"]["input"];
  requestId: Scalars["ID"]["input"];
  returnTo?: InputMaybe<Scalars["String"]["input"]>;
};

export type MutationBillingPlanChangeArgs = {
  price?: InputMaybe<Scalars["String"]["input"]>;
  requestId: Scalars["ID"]["input"];
};

export type MutationBillingPlanKeepArgs = {
  requestId: Scalars["ID"]["input"];
};

export type MutationBillingPortalArgs = {
  orgName?: InputMaybe<Scalars["String"]["input"]>;
  returnTo?: InputMaybe<Scalars["String"]["input"]>;
};

export type Query = {
  __typename?: "Query";
  billingAccount?: Maybe<BillingAccount>;
  billingCheckoutResult: BillingCheckoutStatus;
  /** Overdue invoices with links to pay them at the provider. */
  billingDebts: Array<BillingDebt>;
  /** A fresh provider link to the invoice of a purchase or of an unpaid upgrade. */
  billingInvoice?: Maybe<Scalars["String"]["output"]>;
  /** The current owner's latest checkout that can still be paid. */
  billingPendingCheckout?: Maybe<BillingPendingCheckout>;
  billingPricing: Array<BillingOffer>;
};

export type QueryBillingCheckoutResultArgs = {
  checkoutId: Scalars["ID"]["input"];
  price: Scalars["String"]["input"];
  requestId: Scalars["ID"]["input"];
};

export type QueryBillingInvoiceArgs = {
  purchaseId: Scalars["ID"]["input"];
};

export type BillingOverviewQueryVariables = Exact<{ [key: string]: never }>;

export type BillingOverviewQuery = {
  __typename?: "Query";
  billingAccount?: {
    __typename?: "BillingAccount";
    ownerName?: string | null;
    email?: string | null;
    provider: string;
    providerName: string;
    uniqueEmail: boolean;
    sandbox: boolean;
    connected: boolean;
    credits: string;
    platform: string;
    overdue: boolean;
    graceEndsAt?: string | null;
    needsReview: boolean;
    checkoutMismatch: boolean;
    awaitingDelivery: boolean;
    syncedAt?: string | null;
    plans: Array<{
      __typename?: "BillingPlan";
      label: string;
      kind: string;
      price: string;
      priority?: number | null;
      perSeat: boolean;
      availableForCheckout: boolean;
    }>;
    subscriptions: Array<{
      __typename?: "BillingSubscription";
      id: string;
      status: string;
      prices: Array<string>;
      quantity: number;
      endsAt?: string | null;
      cancelAtEnd: boolean;
      scheduled?: {
        __typename?: "BillingScheduledChange";
        price?: string | null;
        at: string;
        canKeep: boolean;
      } | null;
      unpaidUpgrade?: {
        __typename?: "BillingUnpaidUpgrade";
        price: string;
        invoice: string;
      } | null;
    }>;
    purchases: Array<{
      __typename?: "BillingPurchase";
      id: string;
      amount: string;
      currency: string;
      refunded: string;
      paidAt?: string | null;
    }>;
  } | null;
};

export type StartBillingCheckoutMutationVariables = Exact<{
  price: Scalars["String"]["input"];
  requestId: Scalars["ID"]["input"];
  orgName: Scalars["String"]["input"];
  billingEmail?: InputMaybe<Scalars["String"]["input"]>;
  expectedQuantity?: InputMaybe<Scalars["Int"]["input"]>;
}>;

export type StartBillingCheckoutMutation = {
  __typename?: "Mutation";
  billingCheckout: {
    __typename?: "BillingSession";
    url?: string | null;
    checkoutId?: string | null;
    clientToken?: string | null;
    sandbox?: boolean | null;
  };
};

export type OpenBillingPortalMutationVariables = Exact<{
  orgName: Scalars["String"]["input"];
}>;

export type OpenBillingPortalMutation = {
  __typename?: "Mutation";
  billingPortal: { __typename?: "BillingSession"; url?: string | null };
};

export type RefreshBillingMutationVariables = Exact<{ [key: string]: never }>;

export type RefreshBillingMutation = { __typename?: "Mutation"; billingRefresh: boolean };

export type BillingPricingQueryVariables = Exact<{ [key: string]: never }>;

export type BillingPricingQuery = {
  __typename?: "Query";
  billingPricing: Array<{
    __typename?: "BillingOffer";
    price: string;
    description?: string | null;
    features: Array<string>;
    featured: boolean;
    perSeat: boolean;
    quantity: number;
    quote?: {
      __typename?: "BillingQuote";
      amount: string;
      currency: string;
      interval?: string | null;
      frequency?: number | null;
    } | null;
  }>;
};

export type BillingCheckoutResultQueryVariables = Exact<{
  checkoutId: Scalars["ID"]["input"];
  price: Scalars["String"]["input"];
  requestId: Scalars["ID"]["input"];
}>;

export type BillingCheckoutResultQuery = {
  __typename?: "Query";
  billingCheckoutResult: BillingCheckoutStatus;
};

export type BillingPendingCheckoutQueryVariables = Exact<{ [key: string]: never }>;

export type BillingPendingCheckoutQuery = {
  __typename?: "Query";
  billingPendingCheckout?: {
    __typename?: "BillingPendingCheckout";
    requestId: string;
    price: string;
    session: {
      __typename?: "BillingSession";
      url?: string | null;
      checkoutId?: string | null;
      clientToken?: string | null;
      sandbox?: boolean | null;
    };
  } | null;
};

export type BillingDebtsQueryVariables = Exact<{ [key: string]: never }>;

export type BillingDebtsQuery = {
  __typename?: "Query";
  billingDebts: Array<{
    __typename?: "BillingDebt";
    id: string;
    amount: string;
    currency: string;
    createdAt: string;
    url?: string | null;
  }>;
};

export type BillingInvoiceQueryVariables = Exact<{
  purchaseId: Scalars["ID"]["input"];
}>;

export type BillingInvoiceQuery = { __typename?: "Query"; billingInvoice?: string | null };

export type ChangeBillingPlanMutationVariables = Exact<{
  price?: InputMaybe<Scalars["String"]["input"]>;
  requestId: Scalars["ID"]["input"];
}>;

export type ChangeBillingPlanMutation = {
  __typename?: "Mutation";
  billingPlanChange: {
    __typename?: "BillingPlanChange";
    status: BillingPlanChangeStatus;
    url?: string | null;
  };
};

export type KeepBillingPlanMutationVariables = Exact<{
  requestId: Scalars["ID"]["input"];
}>;

export type KeepBillingPlanMutation = { __typename?: "Mutation"; billingPlanKeep: boolean };

export const BillingOverviewDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "BillingOverview" },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "billingAccount" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "ownerName" } },
                { kind: "Field", name: { kind: "Name", value: "email" } },
                { kind: "Field", name: { kind: "Name", value: "provider" } },
                { kind: "Field", name: { kind: "Name", value: "providerName" } },
                { kind: "Field", name: { kind: "Name", value: "uniqueEmail" } },
                { kind: "Field", name: { kind: "Name", value: "sandbox" } },
                { kind: "Field", name: { kind: "Name", value: "connected" } },
                { kind: "Field", name: { kind: "Name", value: "credits" } },
                { kind: "Field", name: { kind: "Name", value: "platform" } },
                { kind: "Field", name: { kind: "Name", value: "overdue" } },
                { kind: "Field", name: { kind: "Name", value: "graceEndsAt" } },
                { kind: "Field", name: { kind: "Name", value: "needsReview" } },
                { kind: "Field", name: { kind: "Name", value: "checkoutMismatch" } },
                { kind: "Field", name: { kind: "Name", value: "awaitingDelivery" } },
                { kind: "Field", name: { kind: "Name", value: "syncedAt" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "plans" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "label" } },
                      { kind: "Field", name: { kind: "Name", value: "kind" } },
                      { kind: "Field", name: { kind: "Name", value: "price" } },
                      { kind: "Field", name: { kind: "Name", value: "priority" } },
                      { kind: "Field", name: { kind: "Name", value: "perSeat" } },
                      { kind: "Field", name: { kind: "Name", value: "availableForCheckout" } },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "subscriptions" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "id" } },
                      { kind: "Field", name: { kind: "Name", value: "status" } },
                      { kind: "Field", name: { kind: "Name", value: "prices" } },
                      { kind: "Field", name: { kind: "Name", value: "quantity" } },
                      { kind: "Field", name: { kind: "Name", value: "endsAt" } },
                      { kind: "Field", name: { kind: "Name", value: "cancelAtEnd" } },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "scheduled" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "price" } },
                            { kind: "Field", name: { kind: "Name", value: "at" } },
                            { kind: "Field", name: { kind: "Name", value: "canKeep" } },
                          ],
                        },
                      },
                      {
                        kind: "Field",
                        name: { kind: "Name", value: "unpaidUpgrade" },
                        selectionSet: {
                          kind: "SelectionSet",
                          selections: [
                            { kind: "Field", name: { kind: "Name", value: "price" } },
                            { kind: "Field", name: { kind: "Name", value: "invoice" } },
                          ],
                        },
                      },
                    ],
                  },
                },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "purchases" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "id" } },
                      { kind: "Field", name: { kind: "Name", value: "amount" } },
                      { kind: "Field", name: { kind: "Name", value: "currency" } },
                      { kind: "Field", name: { kind: "Name", value: "refunded" } },
                      { kind: "Field", name: { kind: "Name", value: "paidAt" } },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<BillingOverviewQuery, BillingOverviewQueryVariables>;
export const StartBillingCheckoutDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "StartBillingCheckout" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "price" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "requestId" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "orgName" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "billingEmail" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "expectedQuantity" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "Int" } },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "billingCheckout" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "price" },
                value: { kind: "Variable", name: { kind: "Name", value: "price" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "requestId" },
                value: { kind: "Variable", name: { kind: "Name", value: "requestId" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "orgName" },
                value: { kind: "Variable", name: { kind: "Name", value: "orgName" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "billingEmail" },
                value: { kind: "Variable", name: { kind: "Name", value: "billingEmail" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "expectedQuantity" },
                value: { kind: "Variable", name: { kind: "Name", value: "expectedQuantity" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "url" } },
                { kind: "Field", name: { kind: "Name", value: "checkoutId" } },
                { kind: "Field", name: { kind: "Name", value: "clientToken" } },
                { kind: "Field", name: { kind: "Name", value: "sandbox" } },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<StartBillingCheckoutMutation, StartBillingCheckoutMutationVariables>;
export const OpenBillingPortalDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "OpenBillingPortal" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "orgName" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "billingPortal" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "orgName" },
                value: { kind: "Variable", name: { kind: "Name", value: "orgName" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [{ kind: "Field", name: { kind: "Name", value: "url" } }],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<OpenBillingPortalMutation, OpenBillingPortalMutationVariables>;
export const RefreshBillingDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "RefreshBilling" },
      selectionSet: {
        kind: "SelectionSet",
        selections: [{ kind: "Field", name: { kind: "Name", value: "billingRefresh" } }],
      },
    },
  ],
} as unknown as DocumentNode<RefreshBillingMutation, RefreshBillingMutationVariables>;
export const BillingPricingDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "BillingPricing" },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "billingPricing" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "price" } },
                { kind: "Field", name: { kind: "Name", value: "description" } },
                { kind: "Field", name: { kind: "Name", value: "features" } },
                { kind: "Field", name: { kind: "Name", value: "featured" } },
                { kind: "Field", name: { kind: "Name", value: "perSeat" } },
                { kind: "Field", name: { kind: "Name", value: "quantity" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "quote" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "amount" } },
                      { kind: "Field", name: { kind: "Name", value: "currency" } },
                      { kind: "Field", name: { kind: "Name", value: "interval" } },
                      { kind: "Field", name: { kind: "Name", value: "frequency" } },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<BillingPricingQuery, BillingPricingQueryVariables>;
export const BillingCheckoutResultDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "BillingCheckoutResult" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "checkoutId" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "price" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
          },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "requestId" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "billingCheckoutResult" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "checkoutId" },
                value: { kind: "Variable", name: { kind: "Name", value: "checkoutId" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "price" },
                value: { kind: "Variable", name: { kind: "Name", value: "price" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "requestId" },
                value: { kind: "Variable", name: { kind: "Name", value: "requestId" } },
              },
            ],
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<BillingCheckoutResultQuery, BillingCheckoutResultQueryVariables>;
export const BillingPendingCheckoutDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "BillingPendingCheckout" },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "billingPendingCheckout" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "requestId" } },
                { kind: "Field", name: { kind: "Name", value: "price" } },
                {
                  kind: "Field",
                  name: { kind: "Name", value: "session" },
                  selectionSet: {
                    kind: "SelectionSet",
                    selections: [
                      { kind: "Field", name: { kind: "Name", value: "url" } },
                      { kind: "Field", name: { kind: "Name", value: "checkoutId" } },
                      { kind: "Field", name: { kind: "Name", value: "clientToken" } },
                      { kind: "Field", name: { kind: "Name", value: "sandbox" } },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<BillingPendingCheckoutQuery, BillingPendingCheckoutQueryVariables>;
export const BillingDebtsDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "BillingDebts" },
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "billingDebts" },
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "id" } },
                { kind: "Field", name: { kind: "Name", value: "amount" } },
                { kind: "Field", name: { kind: "Name", value: "currency" } },
                { kind: "Field", name: { kind: "Name", value: "createdAt" } },
                { kind: "Field", name: { kind: "Name", value: "url" } },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<BillingDebtsQuery, BillingDebtsQueryVariables>;
export const BillingInvoiceDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "query",
      name: { kind: "Name", value: "BillingInvoice" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "purchaseId" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "billingInvoice" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "purchaseId" },
                value: { kind: "Variable", name: { kind: "Name", value: "purchaseId" } },
              },
            ],
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<BillingInvoiceQuery, BillingInvoiceQueryVariables>;
export const ChangeBillingPlanDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "ChangeBillingPlan" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "price" } },
          type: { kind: "NamedType", name: { kind: "Name", value: "String" } },
        },
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "requestId" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "billingPlanChange" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "price" },
                value: { kind: "Variable", name: { kind: "Name", value: "price" } },
              },
              {
                kind: "Argument",
                name: { kind: "Name", value: "requestId" },
                value: { kind: "Variable", name: { kind: "Name", value: "requestId" } },
              },
            ],
            selectionSet: {
              kind: "SelectionSet",
              selections: [
                { kind: "Field", name: { kind: "Name", value: "status" } },
                { kind: "Field", name: { kind: "Name", value: "url" } },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<ChangeBillingPlanMutation, ChangeBillingPlanMutationVariables>;
export const KeepBillingPlanDocument = {
  kind: "Document",
  definitions: [
    {
      kind: "OperationDefinition",
      operation: "mutation",
      name: { kind: "Name", value: "KeepBillingPlan" },
      variableDefinitions: [
        {
          kind: "VariableDefinition",
          variable: { kind: "Variable", name: { kind: "Name", value: "requestId" } },
          type: {
            kind: "NonNullType",
            type: { kind: "NamedType", name: { kind: "Name", value: "ID" } },
          },
        },
      ],
      selectionSet: {
        kind: "SelectionSet",
        selections: [
          {
            kind: "Field",
            name: { kind: "Name", value: "billingPlanKeep" },
            arguments: [
              {
                kind: "Argument",
                name: { kind: "Name", value: "requestId" },
                value: { kind: "Variable", name: { kind: "Name", value: "requestId" } },
              },
            ],
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<KeepBillingPlanMutation, KeepBillingPlanMutationVariables>;
