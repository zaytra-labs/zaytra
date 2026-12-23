"use client";

import { useIntl } from "react-intl";
import { Badge } from "zaytra/admin";
import type { OpsTenantState } from "@/graphql/ops-types";

const messages = {
  active: { id: "admin.ops.tenant.active", defaultMessage: "Active" },
  suspended: { id: "admin.ops.tenant.suspended", defaultMessage: "Suspended" },
  pendingDeletion: { id: "admin.ops.tenant.pendingDeletion", defaultMessage: "Pending deletion" },
  invited: { id: "admin.ops.tenant.invited", defaultMessage: "Invited" },
  operatorHold: { id: "admin.ops.tenant.operatorHold", defaultMessage: "Operator hold" },
  billingHold: { id: "admin.ops.tenant.billingHold", defaultMessage: "Billing hold" },
  otherHold: { id: "admin.ops.tenant.otherHold", defaultMessage: "{source} hold" },
  inherited: { id: "admin.ops.tenant.inherited", defaultMessage: "Inherited" },
  operatorSource: { id: "admin.ops.tenant.operatorSource", defaultMessage: "Operator" },
  billingSource: { id: "admin.ops.tenant.billingSource", defaultMessage: "Billing" },
};

/** State of an organization, a project or a directory entry, as the Ops API reports it. */
export function TenantStateBadge({ state, deletion }: { state: string; deletion?: boolean }) {
  const intl = useIntl();
  const value = state.toUpperCase();
  if (deletion || value.includes("DELET")) {
    return <Badge variant="warning">{intl.formatMessage(messages.pendingDeletion)}</Badge>;
  }
  if (value === "ACTIVE") {
    return <Badge variant="success">{intl.formatMessage(messages.active)}</Badge>;
  }
  if (value === "SUSPENDED") {
    return <Badge variant="error">{intl.formatMessage(messages.suspended)}</Badge>;
  }
  if (value === "INVITED") {
    return <Badge variant="info">{intl.formatMessage(messages.invited)}</Badge>;
  }
  return <Badge variant="muted">{state}</Badge>;
}

/** IAM reports hold sources in upper case (`OPERATOR`, `BILLING`); other sources pass through. */
export function holdSource(source: string) {
  return source.toLowerCase();
}

/** Readable name of a hold source. */
export function useHoldSourceLabel() {
  const intl = useIntl();
  return (source: string) => {
    switch (holdSource(source)) {
      case "operator":
        return intl.formatMessage(messages.operatorSource);
      case "billing":
        return intl.formatMessage(messages.billingSource);
      default:
        return source;
    }
  };
}

export function TenantHoldBadges({
  state,
}: {
  state: Pick<OpsTenantState, "holds" | "inheritedSuspension">;
}) {
  const intl = useIntl();
  const active = state.holds.filter((hold) => hold.active);
  if (!active.length && !state.inheritedSuspension) {
    return <>—</>;
  }
  return (
    <div className="flex flex-wrap gap-1">
      {active.map((hold) => {
        const source = holdSource(hold.source);
        return (
          <Badge key={hold.source} variant="warning">
            {source === "operator"
              ? intl.formatMessage(messages.operatorHold)
              : source === "billing"
                ? intl.formatMessage(messages.billingHold)
                : intl.formatMessage(messages.otherHold, { source: hold.source })}
          </Badge>
        );
      })}
      {state.inheritedSuspension && (
        <Badge variant="muted">{intl.formatMessage(messages.inherited)}</Badge>
      )}
    </div>
  );
}

export function hasOperatorHold(state: Pick<OpsTenantState, "holds">) {
  return state.holds.some((hold) => holdSource(hold.source) === "operator" && hold.active);
}
