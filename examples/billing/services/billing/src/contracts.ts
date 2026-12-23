import type { IAM, Operations } from "zaytra/broker";
import type { EventOf } from "zaytra/events";

export type Fact = EventOf<
  | "organization.activated"
  | "organization.ownerChanged"
  | "organization.deletionRequested"
  | "organization.restored"
  | "organization.purged"
  | "organization.holdChanged"
  | "operations.entitlementsApplied"
>;

export type Target = { instance: string; org: string };
export type Notice = Target & { id: string } & (
    | { source: "platform"; event: Fact }
    | { source: "scan"; observed: IAM.OrganizationState }
    | { source: "mock" | "operator" }
  );

export interface Interval {
  cutoffAt?: string;
  generation?: number;
  purgedGeneration?: number;
  restoredAt?: string;
  owner?: string;
  finalContact?: string;
}
export interface History {
  requests?: Record<string, Interval>;
  generations?: number[];
  holds?: Partial<Record<"BILLING" | "OPERATOR", { generation: number; active: boolean }>>;
  confirmed?: string[];
  lastOwner?: string;
  lastContact?: string;
}

export type Account = Target & {
  creationKey: string;
  customerId: string | null;
  ownerId: string | null;
  history: History;
  summary: Summary | null;
};
export type Charge = {
  id: string;
  subscriptionId: string;
  price: string;
  chargedAt: string;
  through: string;
  amountMinor: number;
  status: "paid" | "due" | "refunded" | "credited";
};
export type Subscription = { id: string; price: string; monthlyMinor: number; active: boolean };
export interface Customer {
  id: string;
  state: "active" | "frozen" | "archived";
  ownerId: string | null;
  email: string | null;
  subscriptions: Subscription[];
  charges: Charge[];
}

export type Profile = {
  profileCode: string;
  profileVersionId?: string;
  overrides?: Operations.Override[];
};
export type Prices = Record<string, Profile>;
export type Action =
  | { kind: "customer"; creationKey: string; owner: string; email: string }
  | { kind: "status"; status: Customer["state"] }
  | { kind: "adjust"; chargeId: string }
  | { kind: "iam.setHold" | "iam.clearHold"; body: Omit<IAM.ClearHoldParams, "commandKey"> }
  | {
      kind: "operations.applyEntitlements";
      body: Omit<Operations.ApplyEntitlementsParams, "commandKey">;
    };
export type Command = Target & { commandKey: string; action: Action };
export type Receipt = { ok: true; result: unknown } | { ok: false; error: string };
export type Summary = {
  profile: string | null;
  version: string | null;
  lifecycle: string;
  balanceMinor: number;
  payoutMinor: number;
  monthlyMinor: number;
  status: string;
  synchronized: boolean;
  review: string[];
  paidThrough: string | null;
  subscriptions: number;
  latestCommand?: string;
};
