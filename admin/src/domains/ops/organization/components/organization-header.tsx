"use client";

import { useIntl } from "react-intl";
import { LuLock, LuLockOpen, LuSend } from "react-icons/lu";
import { Button } from "zaytra/admin";
import { EntityInfoHeader } from "@/shared/components/entity-info-header";
import { getInitials } from "@/shared/utils/get-initials";
import { TenantStateBadge, hasOperatorHold } from "../../shared/components/tenant-state-badge";
import { useOperatorSession } from "../../shared/session/operator-session";
import { useHoldModal, useProposeOwnerModal } from "../../modals";
import type { useOrganization } from "../hooks";
import { canProposeOwner, isOrganizationOpen } from "../lib";
import { OrganizationTabs } from "./organization-tabs";

const messages = {
  owner: { id: "admin.ops.organization.owner", defaultMessage: "owner" },
  setHold: { id: "admin.ops.organization.setHold", defaultMessage: "Set hold" },
  clearHold: { id: "admin.ops.organization.clearHold", defaultMessage: "Clear hold" },
  proposeOwner: { id: "admin.ops.organization.proposeOwner", defaultMessage: "Propose owner" },
};

export interface OrganizationActionProps {
  organization: NonNullable<ReturnType<typeof useOrganization>["organization"]>;
  name: string;
  size?: "sm" | "default";
}

/** Opens the hold dialog; nothing for an operator who cannot manage holds. */
export function HoldButton({ organization, name, size }: OrganizationActionProps) {
  const intl = useIntl();
  const { can } = useOperatorSession();
  const { push } = useHoldModal();
  if (!isOrganizationOpen(organization) || !can("holds:manage")) {
    return null;
  }
  const held = hasOperatorHold(organization);
  return (
    <Button
      type="button"
      variant="outline"
      size={size}
      onClick={() => push({ organizationId: organization.organizationId, name, clear: held })}
    >
      {held ? <LuLockOpen aria-hidden /> : <LuLock aria-hidden />}
      {intl.formatMessage(held ? messages.clearHold : messages.setHold)}
    </Button>
  );
}

/** Opens the ownership proposal; nothing for an operator who cannot transfer ownership. */
export function ProposeOwnerButton({ organization, name, size }: OrganizationActionProps) {
  const intl = useIntl();
  const { can } = useOperatorSession();
  const { push } = useProposeOwnerModal();
  if (!canProposeOwner(organization) || !can("ownership:transfer")) {
    return null;
  }
  return (
    <Button
      type="button"
      variant="outline"
      size={size}
      onClick={() => push({ organizationId: organization.organizationId, name })}
    >
      <LuSend aria-hidden />
      {intl.formatMessage(messages.proposeOwner)}
    </Button>
  );
}

/** Title, identifiers, commands and page links shared by the pages of one organization. */
export function OrganizationHeader({ organization, name }: OrganizationActionProps) {
  const intl = useIntl();
  const { organizationId, handle, ownerUserId } = organization;
  return (
    <>
      <EntityInfoHeader
        title={name}
        titleTestId="page-title"
        avatar={{ fallback: getInitials(name), shape: "square" }}
        badges={
          <TenantStateBadge
            state={organization.effectiveState}
            deletion={!!organization.deletionRequest}
          />
        }
        identifiers={[
          { key: "handle", value: handle, displayValue: "/" + handle, mono: true },
          ...(ownerUserId
            ? [
                {
                  key: "owner" as const,
                  label: intl.formatMessage(messages.owner),
                  value: ownerUserId,
                  mono: true,
                },
              ]
            : []),
          { key: "id", value: organizationId, mono: true },
        ]}
        actionsExtra={
          <>
            <ProposeOwnerButton organization={organization} name={name} />
            <HoldButton organization={organization} name={name} />
          </>
        }
      />
      <OrganizationTabs organizationId={organizationId} />
    </>
  );
}
