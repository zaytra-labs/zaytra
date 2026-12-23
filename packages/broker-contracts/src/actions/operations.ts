import type { LimitTerm, Snapshot } from "@zaytra/service-config";

export interface Override {
  key: string;
  term: LimitTerm;
  projectId?: string;
  expiresAt?: string;
}

export type ApplyEntitlementsParams = {
  organizationId: string;
  commandKey: string;
  reason: string;
  effectiveAt?: "IMMEDIATE" | string;
  overrides?: Override[];
  replacePending?: boolean;
  externalRef?: string;
} & (
  | { profileCode: string; profileVersionId?: never }
  | { profileCode?: never; profileVersionId: string }
);

export type ApplyEntitlementsResult =
  { kind: "assign"; target: string; profileVersionId: string } | { state: "PURGED" };

export interface GetEntitlementStateParams {
  organizationId: string;
}

export interface GetEntitlementStateResult {
  profile?: {
    id: string;
    code: string;
    version: number;
    active: boolean;
    activationError: string | null;
    overrides: Override[];
    scheduled: {
      effectiveAt: string;
      profileCode?: string;
      profileVersionId?: string;
      version?: number;
      overrides: Override[];
    }[];
  };
  services: {
    desired: Snapshot;
    installed: Snapshot | null;
    effective: Snapshot | null;
    unavailableKeys: string[];
    lag: number;
    error: string | null;
    updatedAt: string | Date;
    confirmedAt: string | Date | null;
    observations: {
      key: string;
      target: string;
      value: number | null;
      reserved: number | null;
      observedAt: string | null;
      available: boolean;
      stale: boolean;
    }[];
  }[];
}
