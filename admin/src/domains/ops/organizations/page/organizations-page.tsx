/**
 * @e2eScope Ops organizations
 * @e2e UI-oorg — Find an organization by handle, name or owner
 * @e2e UI-oosr — Show the state of an organization and act on it from the list
 * @e2e UI-oorl — Offer only the actions of the operator role
 * @e2e UI-oole — Load the organization list again after a failure
 */
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  LuEllipsis,
  LuExternalLink,
  LuLock,
  LuLockOpen,
  LuPlus,
  LuSend,
  LuTrash2,
} from "react-icons/lu";
import { useIntl } from "react-intl";
import {
  ActionMenu,
  Button,
  DataTableFrame,
  TableCell,
  TableRow,
  useConfirm,
  type ActionMenuItem,
} from "zaytra/admin";
import { DataLayout } from "@/layouts/data";
import { LoadMore } from "@/ui-kit/cursor-pagination";
import { useDeletionConfirm, useTenantDeletion } from "../../organization/hooks";
import { canProposeOwner, isOrganizationOpen } from "../../organization/lib";
import { OpsErrorState } from "../../shared/components/ops-error";
import { OpsSearch, useSettled } from "../../shared/components/ops-search";
import { CellText, OpsTable } from "../../shared/components/ops-table";
import {
  TenantHoldBadges,
  TenantStateBadge,
  hasOperatorHold,
} from "../../shared/components/tenant-state-badge";
import { OperatorSlot, useOperatorPlacements } from "../../shared/extensions/operator-extensions";
import { formatDate } from "../../shared/format";
import { useOperatorSession } from "../../shared/session/operator-session";
import { useHoldModal, useInviteOwnerModal, useProposeOwnerModal } from "../../modals";
import { useOrganizationDirectory, useOrganizationStates } from "../hooks";

const messages = {
  title: { id: "admin.ops.organizations.title", defaultMessage: "Organizations" },
  description: {
    id: "admin.ops.organizations.description",
    defaultMessage:
      "Every organization on this installation. Search matches a handle, a display name or a pasted owner ID.",
  },
  search: {
    id: "admin.ops.organizations.search",
    defaultMessage: "Search handle, name or owner ID",
  },
  organization: { id: "admin.ops.organizations.organization", defaultMessage: "Organization" },
  owner: { id: "admin.ops.organizations.owner", defaultMessage: "Owner ID" },
  state: { id: "admin.ops.organizations.state", defaultMessage: "State" },
  holds: { id: "admin.ops.organizations.holds", defaultMessage: "Holds" },
  deletion: { id: "admin.ops.organizations.deletion", defaultMessage: "Deletion" },
  restorable: { id: "admin.ops.organizations.restorable", defaultMessage: "Restorable until then" },
  empty: { id: "admin.ops.organizations.empty", defaultMessage: "No organization matches." },
  invite: { id: "admin.ops.organizations.invite", defaultMessage: "Invite owner" },
  rowActions: {
    id: "admin.ops.organizations.rowActions",
    defaultMessage: "Organization actions",
  },
  open: { id: "admin.ops.organizations.open", defaultMessage: "Open" },
  setHold: { id: "admin.ops.organization.setHold", defaultMessage: "Set hold" },
  clearHold: { id: "admin.ops.organization.clearHold", defaultMessage: "Clear hold" },
  proposeOwner: { id: "admin.ops.organization.proposeOwner", defaultMessage: "Propose owner" },
  requestDeletion: {
    id: "admin.ops.organization.requestDeletion",
    defaultMessage: "Request deletion",
  },
  loaded: {
    id: "admin.ops.organizations.loaded",
    defaultMessage: "{count, plural, one {# organization loaded} other {# organizations loaded}}",
  },
  loadMore: { id: "admin.ops.organizations.loadMore", defaultMessage: "Load more states" },
};

const organizationPath = (id: string) => "/organizations/" + encodeURIComponent(id);

type OrganizationState = ReturnType<typeof useOrganizationStates>["items"][number];
type DirectoryEntry = ReturnType<typeof useOrganizationDirectory>["items"][number];

/** The console's landing page; services may add overview widgets above the directory. */
export default function OrganizationsPage() {
  const intl = useIntl();
  const { can } = useOperatorSession();
  const [search, setSearch] = useState("");
  const directory = useOrganizationDirectory(useSettled(search));
  const states = useOrganizationStates();
  const widgets = useOperatorPlacements("platform.overview.widgets");
  const { push: openInviteOwner } = useInviteOwnerModal();
  const { push: openHold } = useHoldModal();
  const { push: openProposeOwner } = useProposeOwnerModal();
  const { requestDeletion } = useTenantDeletion();
  const deletionConfirm = useDeletionConfirm();
  const confirm = useConfirm();
  const router = useRouter();
  const byId = useMemo(
    () => new Map(states.items.map((item) => [item.organizationId, item])),
    [states.items],
  );
  const error = directory.error ?? states.error;

  // The state of an organization may be on a page that is not loaded yet; then only its page opens.
  const rowActions = (
    entry: DirectoryEntry,
    state: OrganizationState | undefined,
  ): ActionMenuItem[] => {
    const organizationId = entry.id;
    const name = entry.displayName;
    const items: ActionMenuItem[] = [
      {
        key: "open",
        icon: <LuExternalLink />,
        label: intl.formatMessage(messages.open),
        onClick: () => router.push(organizationPath(organizationId)),
      },
    ];
    // A purge cannot be stopped or changed.
    if (!state || !isOrganizationOpen(state)) {
      return items;
    }
    if (can("holds:manage")) {
      const held = hasOperatorHold(state);
      items.push({
        key: "hold",
        icon: held ? <LuLockOpen /> : <LuLock />,
        label: intl.formatMessage(held ? messages.clearHold : messages.setHold),
        onClick: () => openHold({ organizationId, name, clear: held }),
      });
    }
    if (canProposeOwner(state) && can("ownership:transfer")) {
      items.push({
        key: "owner",
        icon: <LuSend />,
        label: intl.formatMessage(messages.proposeOwner),
        onClick: () => openProposeOwner({ organizationId, name }),
      });
    }
    if (!state.deletionRequest && can("organizations:delete")) {
      items.push(
        { type: "divider", key: "divider" },
        {
          key: "delete",
          icon: <LuTrash2 />,
          danger: true,
          label: intl.formatMessage(messages.requestDeletion),
          onClick: () =>
            void confirm({
              ...deletionConfirm({ name, handle: state.handle }),
              onConfirm: () => requestDeletion(organizationId, state.handle),
            }),
        },
      );
    }
    return items;
  };

  return (
    <DataLayout
      name="ops-organizations"
      title={intl.formatMessage(messages.title)}
      description={intl.formatMessage(messages.description)}
      loading={directory.loading}
      fullWidth
      extra={
        can("owners:invite") && (
          <Button type="button" variant="outline" onClick={() => openInviteOwner({})}>
            <LuPlus aria-hidden />
            {intl.formatMessage(messages.invite)}
          </Button>
        )
      }
      toolbar={
        <OpsSearch
          label={intl.formatMessage(messages.search)}
          value={search}
          onChange={setSearch}
        />
      }
    >
      {widgets.length > 0 && (
        <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {widgets.map((item) => (
            <OperatorSlot key={item.key} item={item} />
          ))}
        </div>
      )}
      {error ? (
        <OpsErrorState
          error={error}
          onRetry={() => {
            void directory.refetch();
            void states.refetch();
          }}
        />
      ) : (
        <DataTableFrame>
          <OpsTable
            columns={[
              {
                key: "organization",
                label: intl.formatMessage(messages.organization),
                className: "w-[28%]",
              },
              { key: "owner", label: intl.formatMessage(messages.owner) },
              { key: "state", label: intl.formatMessage(messages.state) },
              { key: "holds", label: intl.formatMessage(messages.holds) },
              { key: "deletion", label: intl.formatMessage(messages.deletion) },
              {
                key: "actions",
                label: intl.formatMessage(messages.rowActions),
                className: "w-12",
                hidden: true,
              },
            ]}
            empty={directory.items.length ? undefined : intl.formatMessage(messages.empty)}
          >
            {directory.items.map((entry) => {
              const state = byId.get(entry.id);
              const invited = entry.state === "INVITED";
              return (
                <TableRow key={entry.id}>
                  <TableCell>
                    <CellText
                      title={
                        invited ? (
                          entry.displayName
                        ) : (
                          <Link
                            className="font-medium hover:underline"
                            href={organizationPath(entry.id)}
                          >
                            {entry.displayName}
                          </Link>
                        )
                      }
                      sub={"/" + entry.handle}
                      subMono
                    />
                  </TableCell>
                  <TableCell>
                    <CellText mono title={entry.owner ?? "—"} />
                  </TableCell>
                  <TableCell>
                    <TenantStateBadge
                      state={state?.effectiveState ?? entry.state}
                      deletion={!!state?.deletionRequest}
                    />
                  </TableCell>
                  <TableCell>{state ? <TenantHoldBadges state={state} /> : "—"}</TableCell>
                  <TableCell>
                    {state?.deletionRequest ? (
                      <CellText
                        title={formatDate(state.deletionRequest.purgeDeadlineAt)}
                        sub={intl.formatMessage(messages.restorable)}
                      />
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {invited ? null : (
                      <ActionMenu align="end" items={rowActions(entry, state)}>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={intl.formatMessage(messages.rowActions)}
                        >
                          <LuEllipsis aria-hidden />
                        </Button>
                      </ActionMenu>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </OpsTable>
        </DataTableFrame>
      )}
      {error ? null : (
        <LoadMore
          summary={intl.formatMessage(messages.loaded, { count: directory.items.length })}
          label={intl.formatMessage(messages.loadMore)}
          hasMore={!!states.nextCursor}
          loading={states.loadingMore}
          onLoadMore={() => void states.loadMore()}
        />
      )}
    </DataLayout>
  );
}
