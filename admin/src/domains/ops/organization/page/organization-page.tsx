/**
 * @e2eScope Ops organizations
 * @e2e UI-odel — Request the deletion of an organization and restore it
 * @e2e UI-oonf — Report an unknown organization
 * @e2e UI-oohd — Keep a billing hold apart from the operator hold
 * @e2e UI-ooro — Show an organization to a limited role without its actions
 * @e2e UI-oorf — Explain a refused owner and an outdated page
 */
"use client";

import { useRouter } from "next/navigation";
import { useIntl } from "react-intl";
import { LuEllipsis, LuInfo, LuLock, LuLockOpen, LuTrash2 } from "react-icons/lu";
import {
  ActionMenu,
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  DangerZone,
  DataTableFrame,
  EmptyState,
  RecordFields,
  Section,
  TableCell,
  TableRow,
  Text,
  type DangerZoneRow,
} from "zaytra/admin";
import { DataLayout } from "@/layouts/data";
import { useBreadcrumbs } from "@/layouts/shell";
import type { ModulePageProps } from "@/registry";
import { LoadMore } from "@/ui-kit/cursor-pagination";
import { OpsErrorState } from "../../shared/components/ops-error";
import { CellText, OpsTable } from "../../shared/components/ops-table";
import {
  hasOperatorHold,
  holdSource,
  TenantHoldBadges,
  TenantStateBadge,
  useHoldSourceLabel,
} from "../../shared/components/tenant-state-badge";
import { OperatorOrganizationSlots } from "../../shared/extensions/operator-extensions";
import { formatDate } from "../../shared/format";
import { routeParam } from "../../shared/route-param";
import { useOperatorSession } from "../../shared/session/operator-session";
import { useHoldModal } from "../../modals";
import { HoldButton, OrganizationHeader, ProposeOwnerButton } from "../components";
import {
  useDeletionConfirm,
  useOrganization,
  useOrganizationProjects,
  useRestoreConfirm,
  useTenantDeletion,
} from "../hooks";
import { isOrganizationOpen } from "../lib";

const messages = {
  notFound: { id: "admin.ops.organization.notFound", defaultMessage: "Organization not found." },
  setHold: { id: "admin.ops.organization.setHold", defaultMessage: "Set hold" },
  clearHold: { id: "admin.ops.organization.clearHold", defaultMessage: "Clear hold" },
  lifecycle: { id: "admin.ops.organization.lifecycle", defaultMessage: "Lifecycle" },
  lifecycleDescription: {
    id: "admin.ops.organization.lifecycleDescription",
    defaultMessage:
      "Organization state and the holds that suspend it. Each source keeps its own hold.",
  },
  lifecycleState: { id: "admin.ops.organization.lifecycleState", defaultMessage: "Lifecycle" },
  effectiveState: {
    id: "admin.ops.organization.effectiveState",
    defaultMessage: "Effective state",
  },
  generation: { id: "admin.ops.organization.generation", defaultMessage: "Lifecycle generation" },
  deletion: { id: "admin.ops.organization.deletion", defaultMessage: "Deletion" },
  restorable: {
    id: "admin.ops.organization.restorable",
    defaultMessage: "Restorable until {date}",
  },
  notRequested: { id: "admin.ops.organization.notRequested", defaultMessage: "Not requested" },
  source: { id: "admin.ops.organization.source", defaultMessage: "Source" },
  holdState: { id: "admin.ops.organization.holdState", defaultMessage: "State" },
  reason: { id: "admin.ops.organization.reason", defaultMessage: "Reason" },
  changed: { id: "admin.ops.organization.changed", defaultMessage: "Changed" },
  holdGeneration: { id: "admin.ops.organization.holdGeneration", defaultMessage: "Generation" },
  holdSet: { id: "admin.ops.organization.holdSet", defaultMessage: "Set" },
  holdCleared: { id: "admin.ops.organization.holdCleared", defaultMessage: "Cleared" },
  setBy: {
    id: "admin.ops.organization.setBy",
    defaultMessage:
      "{source, select, operator {Set by an operator} billing {Set by the billing service} other {Set by the {source} service}}",
  },
  billingHoldTitle: {
    id: "admin.ops.organization.billingHoldTitle",
    defaultMessage: "Billing holds are managed by billing",
  },
  billingHoldText: {
    id: "admin.ops.organization.billingHoldText",
    defaultMessage:
      "Operators can set and clear only the operator hold. A billing hold clears when the billing service clears it.",
  },
  noHolds: { id: "admin.ops.organization.noHolds", defaultMessage: "No hold was ever set." },
  projects: { id: "admin.ops.organization.projects", defaultMessage: "Projects" },
  projectsDescription: {
    id: "admin.ops.organization.projectsDescription",
    defaultMessage:
      "Projects inherit the organization state. A hold on a project suspends only that project.",
  },
  project: { id: "admin.ops.organization.project", defaultMessage: "Project" },
  holds: { id: "admin.ops.organization.holds", defaultMessage: "Holds" },
  inherited: { id: "admin.ops.organization.inherited", defaultMessage: "Inherited" },
  yes: { id: "admin.ops.organization.yes", defaultMessage: "Yes" },
  no: { id: "admin.ops.organization.no", defaultMessage: "No" },
  rowActions: { id: "admin.ops.organization.rowActions", defaultMessage: "Project actions" },
  loadMore: { id: "admin.ops.organization.loadMore", defaultMessage: "Load more projects" },
  noProjects: { id: "admin.ops.organization.noProjects", defaultMessage: "No projects." },
  ownershipDescription: {
    id: "admin.ops.organization.ownershipDescription",
    defaultMessage: "Transfer is a proposal: the recipient accepts it after signing in again.",
  },
  ownership: { id: "admin.ops.organization.ownership", defaultMessage: "Ownership" },
  currentOwner: { id: "admin.ops.organization.currentOwner", defaultMessage: "Current owner" },
  requestDeletion: {
    id: "admin.ops.organization.requestDeletion",
    defaultMessage: "Request deletion",
  },
  requestDeletionText: {
    id: "admin.ops.organization.requestDeletionText",
    defaultMessage:
      "Only an Owner can request deletion. The organization can be restored for 30 days. The request asks for the handle to confirm.",
  },
  restore: { id: "admin.ops.organization.restore", defaultMessage: "Restore" },
  restoreText: {
    id: "admin.ops.organization.restoreText",
    defaultMessage:
      "Closed {closed}. Restorable until {deadline}, then the organization is purged.",
  },
};

export default function OrganizationPage({ pathParams }: ModulePageProps) {
  const organizationId = routeParam(pathParams.organizationId);
  const intl = useIntl();
  const router = useRouter();
  const { can } = useOperatorSession();
  const { organization, name, loading, error, refetch } = useOrganization(organizationId);
  const projects = useOrganizationProjects(organizationId);
  const { requestDeletion, restoreTenant } = useTenantDeletion();
  const { push: openHold } = useHoldModal();
  const deletionConfirm = useDeletionConfirm();
  const restoreConfirm = useRestoreConfirm();
  const sourceLabel = useHoldSourceLabel();
  useBreadcrumbs([{ label: name }]);
  const back = () => router.push("/organizations");

  if (error || !organization) {
    return (
      <DataLayout name="ops-organization" loading={loading} onBack={back}>
        {error ? (
          <OpsErrorState error={error} onRetry={() => void refetch()} />
        ) : (
          !loading && <EmptyState heading title={intl.formatMessage(messages.notFound)} />
        )}
      </DataLayout>
    );
  }

  const deletion = organization.deletionRequest;
  const open = isOrganizationOpen(organization);
  // Projects change only while the organization is active.
  const projectsOpen = organization.lifecycle === "ACTIVE";
  const yesNo = (value: boolean) => intl.formatMessage(value ? messages.yes : messages.no);
  const dangerRows: DangerZoneRow[] = [];
  if (open && deletion?.withinRecovery && can("organizations:restore")) {
    dangerRows.push({
      key: "restore",
      title: intl.formatMessage(messages.restore),
      description: intl.formatMessage(messages.restoreText, {
        closed: formatDate(deletion.cutoffAt),
        deadline: formatDate(deletion.purgeDeadlineAt),
      }),
      actionLabel: intl.formatMessage(messages.restore),
      confirm: restoreConfirm(name, deletion),
      onAction: () => restoreTenant(organizationId, deletion.requestId),
    });
  }
  if (open && !deletion && can("organizations:delete")) {
    dangerRows.push({
      key: "delete",
      title: intl.formatMessage(messages.requestDeletion),
      description: intl.formatMessage(messages.requestDeletionText),
      actionLabel: intl.formatMessage(messages.requestDeletion),
      icon: <LuTrash2 />,
      confirm: deletionConfirm({ name, handle: organization.handle }),
      onAction: () => requestDeletion(organizationId, organization.handle),
    });
  }

  return (
    <DataLayout name="ops-organization">
      <div className="flex flex-col gap-6">
        <OrganizationHeader organization={organization} name={name} />
        <Section
          variant="plain"
          title={intl.formatMessage(messages.lifecycle)}
          description={intl.formatMessage(messages.lifecycleDescription)}
          actions={<HoldButton organization={organization} name={name} size="sm" />}
        >
          <div className="flex flex-col gap-4">
            <RecordFields
              items={[
                {
                  label: intl.formatMessage(messages.lifecycleState),
                  value: <Text code>{organization.lifecycle}</Text>,
                },
                {
                  label: intl.formatMessage(messages.effectiveState),
                  value: (
                    <TenantStateBadge state={organization.effectiveState} deletion={!!deletion} />
                  ),
                },
                {
                  label: intl.formatMessage(messages.generation),
                  value: organization.lifecycleGeneration,
                },
                {
                  label: intl.formatMessage(messages.deletion),
                  value: deletion
                    ? intl.formatMessage(messages.restorable, {
                        date: formatDate(deletion.purgeDeadlineAt),
                      })
                    : intl.formatMessage(messages.notRequested),
                },
              ]}
            />
            <DataTableFrame>
              <OpsTable
                columns={[
                  { key: "source", label: intl.formatMessage(messages.source) },
                  { key: "state", label: intl.formatMessage(messages.holdState) },
                  {
                    key: "reason",
                    label: intl.formatMessage(messages.reason),
                    className: "w-[40%]",
                  },
                  { key: "changed", label: intl.formatMessage(messages.changed) },
                  {
                    key: "generation",
                    label: intl.formatMessage(messages.holdGeneration),
                    align: "right",
                  },
                ]}
                empty={organization.holds.length ? undefined : intl.formatMessage(messages.noHolds)}
              >
                {organization.holds.map((hold) => (
                  <TableRow key={hold.source}>
                    <TableCell>
                      <CellText
                        title={sourceLabel(hold.source)}
                        sub={intl.formatMessage(messages.setBy, {
                          source: holdSource(hold.source),
                        })}
                      />
                    </TableCell>
                    <TableCell>
                      <Badge variant={hold.active ? "error" : "muted"}>
                        {intl.formatMessage(hold.active ? messages.holdSet : messages.holdCleared)}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-normal">{hold.reason}</TableCell>
                    <TableCell>{formatDate(hold.changedAt)}</TableCell>
                    <TableCell className="text-right tabular-nums">{hold.generation}</TableCell>
                  </TableRow>
                ))}
              </OpsTable>
            </DataTableFrame>
            <Alert role="note">
              <LuInfo aria-hidden />
              <AlertTitle>{intl.formatMessage(messages.billingHoldTitle)}</AlertTitle>
              <AlertDescription>{intl.formatMessage(messages.billingHoldText)}</AlertDescription>
            </Alert>
          </div>
        </Section>
        <Section
          variant="plain"
          title={intl.formatMessage(messages.projects)}
          description={intl.formatMessage(messages.projectsDescription)}
          loading={projects.loading}
          flush
        >
          {projects.error ? (
            <OpsErrorState error={projects.error} onRetry={() => void projects.refetch()} />
          ) : (
            <OpsTable
              columns={[
                { key: "project", label: intl.formatMessage(messages.project) },
                { key: "state", label: intl.formatMessage(messages.holdState) },
                { key: "holds", label: intl.formatMessage(messages.holds) },
                { key: "inherited", label: intl.formatMessage(messages.inherited) },
                {
                  key: "actions",
                  label: intl.formatMessage(messages.rowActions),
                  className: "w-12",
                  hidden: true,
                },
              ]}
              empty={projects.items.length ? undefined : intl.formatMessage(messages.noProjects)}
            >
              {projects.items.map((project) => {
                const projectHeld = hasOperatorHold(project);
                const projectId = project.projectId;
                return (
                  <TableRow key={projectId ?? project.handle}>
                    <TableCell>
                      <CellText
                        title={project.handle}
                        sub={"/" + organization.handle + "/" + project.handle}
                        subMono
                      />
                    </TableCell>
                    <TableCell>
                      <TenantStateBadge state={project.effectiveState} />
                    </TableCell>
                    <TableCell>
                      <TenantHoldBadges state={{ ...project, inheritedSuspension: false }} />
                    </TableCell>
                    <TableCell>{yesNo(!!project.inheritedSuspension)}</TableCell>
                    <TableCell className="text-right">
                      {projectsOpen && can("holds:manage") && projectId && (
                        <ActionMenu
                          items={[
                            {
                              key: "hold",
                              icon: projectHeld ? <LuLockOpen /> : <LuLock />,
                              label: intl.formatMessage(
                                projectHeld ? messages.clearHold : messages.setHold,
                              ),
                              onClick: () =>
                                openHold({
                                  organizationId,
                                  projectId,
                                  name: project.handle,
                                  clear: projectHeld,
                                }),
                            },
                          ]}
                        >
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
          )}
        </Section>
        {projects.nextCursor && (
          <LoadMore
            className="-mt-6"
            label={intl.formatMessage(messages.loadMore)}
            hasMore
            loading={projects.loadingMore}
            onLoadMore={() => void projects.loadMore()}
          />
        )}
        <OperatorOrganizationSlots organizationId={organizationId} />
        <Section
          title={intl.formatMessage(messages.ownership)}
          description={intl.formatMessage(messages.ownershipDescription)}
          actions={<ProposeOwnerButton organization={organization} name={name} size="sm" />}
        >
          <RecordFields
            items={[
              {
                label: intl.formatMessage(messages.currentOwner),
                value: organization.ownerUserId ? (
                  <Text code>{organization.ownerUserId}</Text>
                ) : (
                  "—"
                ),
              },
            ]}
          />
        </Section>
        {dangerRows.length > 0 && (
          <DangerZone title={intl.formatMessage(messages.deletion)} rows={dangerRows} />
        )}
      </div>
    </DataLayout>
  );
}
