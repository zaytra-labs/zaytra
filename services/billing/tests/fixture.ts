import type { IAM, Operations } from "@zaytra/broker-contracts";
import { observation } from "../src/platform.js";

import type { Config, Snapshot } from "../src/domain.js";

export const config: Config = {
  instance: "test",
  account: "merchant",
  provider: "stripe",
  environment: "sandbox",
  platform: "broker",
  freeProfileCode: "free",
  returnUrl: "https://example.test/return",
  plans: [
    {
      kind: "subscription",
      label: "Pro",
      price: "pro",
      priority: 10,
      profileCode: "v2",
      availableForCheckout: true,
      featured: true,
      features: [],
    },
    {
      kind: "credits",
      label: "10 credits",
      price: "credits",
      credits: 10,
      availableForCheckout: true,
      featured: false,
      features: [],
    },
  ],
};
export function paid(): Snapshot {
  return {
    subscriptions: [
      { id: "s1", status: "active", prices: ["pro"], endsAt: null, cancelAtEnd: false },
    ],
    overdue: false,
    purchases: [
      {
        id: "inv1",
        amount: "1200",
        createdAt: "2025-12-30T00:00:00Z",
        paidAt: "2026-01-01T00:00:00Z",
        currency: "USD",
        lines: [{ id: "l1", price: "credits", quantity: 1 }],
        refunds: [],
      },
    ],
  };
}

export const orgId = "10000000-0000-4000-8000-000000000001";
export const versionId = "10000000-0000-4000-8000-000000000002";
export const org: IAM.OrganizationState = {
  organizationId: orgId,
  handle: "shop",
  ownerUserId: "owner",
  lifecycle: "ACTIVE",
  lifecycleGeneration: 0,
  effectiveState: "ACTIVE",
  effectiveSuspended: false,
  holds: [],
  deletionRequest: null,
};
export function policy(code = "free"): Operations.GetEntitlementStateResult {
  const snapshot = {
    service: "iam",
    scope: "organization" as const,
    target: orgId,
    limits: {},
    revision: 1,
  };
  return {
    profile: {
      id: versionId,
      code,
      version: 1,
      active: true,
      activationError: null,
      scheduled: [],
      overrides: [],
    },
    services: [
      {
        desired: snapshot,
        installed: snapshot,
        effective: snapshot,
        lag: 0,
        error: null,
        updatedAt: "2026-01-01T00:00:00Z",
        confirmedAt: "2026-01-01T00:00:01Z",
        unavailableKeys: [],
        observations: [],
      },
    ],
  };
}
export const current = observation(org, policy());
