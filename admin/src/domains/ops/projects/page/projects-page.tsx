/**
 * @e2eScope Ops projects
 * @e2e UI-oprj — Hold and release one project from the list
 * @e2e UI-oppj — Show the own hold of a project and the state of its organization
 * @e2e UI-oppg — Load a long project list in parts, also after a failure
 */
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { LuEllipsis, LuExternalLink, LuLock, LuLockOpen } from "react-icons/lu";
import { useIntl } from "react-intl";
import {
  ActionMenu,
  Button,
  DataTableFrame,
  TableCell,
  TableRow,
  type ActionMenuItem,
} from "zaytra/admin";
import { DataLayout } from "@/layouts/data";
import { LoadMore } from "@/ui-kit/cursor-pagination";
import { useOrganizationDirectory } from "../../organizations/hooks";
import { OpsErrorState } from "../../shared/components/ops-error";
import { CellText, OpsTable } from "../../shared/components/ops-table";
import {
  TenantHoldBadges,
  TenantStateBadge,
  hasOperatorHold,
} from "../../shared/components/tenant-state-badge";
import { formatDate } from "../../shared/format";
import { useOperatorSession } from "../../shared/session/operator-session";
import { useHoldModal } from "../../modals";
import { useProjectStates } from "../hooks";

const messages = {
  title: { id: "admin.ops.projects.title", defaultMessage: "Projects" },
  description: {
    id: "admin.ops.projects.description",
    defaultMessage:
      "Every project on this installation. A project is suspended by its own hold or by the state of its organization.",
  },
  project: { id: "admin.ops.projects.project", defaultMessage: "Project" },
  organization: { id: "admin.ops.projects.organization", defaultMessage: "Organization" },
  state: { id: "admin.ops.projects.state", defaultMessage: "State" },
  holds: { id: "admin.ops.projects.holds", defaultMessage: "Holds" },
  deletion: { id: "admin.ops.projects.deletion", defaultMessage: "Deletion" },
  withOrganization: {
    id: "admin.ops.projects.withOrganization",
    defaultMessage: "With the organization",
  },
  empty: { id: "admin.ops.projects.empty", defaultMessage: "There are no projects yet." },
  setHold: { id: "admin.ops.projects.setHold", defaultMessage: "Set hold" },
  clearHold: { id: "admin.ops.projects.clearHold", defaultMessage: "Clear hold" },
  openOrganization: {
    id: "admin.ops.projects.openOrganization",
    defaultMessage: "Open organization",
  },
  rowActions: { id: "admin.ops.projects.rowActions", defaultMessage: "Project actions" },
  loaded: {
    id: "admin.ops.projects.loaded",
    defaultMessage: "{count, plural, one {# project loaded} other {# projects loaded}}",
  },
  loadMore: { id: "admin.ops.projects.loadMore", defaultMessage: "Load more" },
};

export default function ProjectsPage() {
  const intl = useIntl();
  const router = useRouter();
  const { can } = useOperatorSession();
  const projects = useProjectStates();
  const directory = useOrganizationDirectory("");
  const { push: openHold } = useHoldModal();
  const organizations = useMemo(
    () => new Map(directory.items.map((item) => [item.id, item])),
    [directory.items],
  );
  return (
    <DataLayout
      name="ops-projects"
      title={intl.formatMessage(messages.title)}
      description={intl.formatMessage(messages.description)}
      loading={projects.initialLoading}
      fullWidth
    >
      {projects.error ? (
        <OpsErrorState error={projects.error} onRetry={() => void projects.refetch()} />
      ) : (
        <DataTableFrame>
          <OpsTable
            columns={[
              { key: "project", label: intl.formatMessage(messages.project), className: "w-[24%]" },
              { key: "organization", label: intl.formatMessage(messages.organization) },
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
            empty={projects.items.length ? undefined : intl.formatMessage(messages.empty)}
          >
            {projects.items.map((project) => {
              const owner = organizations.get(project.organizationId);
              const organizationHandle = owner?.handle ?? "…";
              const organizationPath =
                "/organizations/" + encodeURIComponent(project.organizationId);
              const held = hasOperatorHold(project);
              const projectId = project.projectId;
              const actions: ActionMenuItem[] = [
                {
                  key: "organization",
                  icon: <LuExternalLink />,
                  label: intl.formatMessage(messages.openOrganization),
                  onClick: () => router.push(organizationPath),
                },
              ];
              // IAM changes a project only while its organization is active.
              if (can("holds:manage") && projectId && project.parentLifecycle === "ACTIVE") {
                actions.unshift({
                  key: "hold",
                  icon: held ? <LuLockOpen /> : <LuLock />,
                  label: intl.formatMessage(held ? messages.clearHold : messages.setHold),
                  onClick: () =>
                    openHold({
                      organizationId: project.organizationId,
                      projectId,
                      name: project.handle,
                      clear: held,
                    }),
                });
              }
              return (
                <TableRow key={projectId ?? project.handle}>
                  <TableCell>
                    <CellText
                      title={<span className="font-medium">{project.handle}</span>}
                      sub={"/" + organizationHandle + "/" + project.handle}
                      subMono
                    />
                  </TableCell>
                  <TableCell>
                    <Link className="hover:underline" href={organizationPath}>
                      {owner?.displayName ?? organizationHandle}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <TenantStateBadge
                      state={project.effectiveState}
                      deletion={!!project.deletionRequest}
                    />
                  </TableCell>
                  <TableCell>
                    <TenantHoldBadges state={project} />
                  </TableCell>
                  <TableCell>
                    {project.deletionRequest ? (
                      <CellText
                        title={formatDate(project.deletionRequest.purgeDeadlineAt)}
                        sub={
                          project.parentLifecycle && project.parentLifecycle !== "ACTIVE"
                            ? intl.formatMessage(messages.withOrganization)
                            : undefined
                        }
                      />
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <ActionMenu items={actions}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={intl.formatMessage(messages.rowActions)}
                      >
                        <LuEllipsis aria-hidden />
                      </Button>
                    </ActionMenu>
                  </TableCell>
                </TableRow>
              );
            })}
          </OpsTable>
        </DataTableFrame>
      )}
      {projects.error ? null : (
        <LoadMore
          summary={intl.formatMessage(messages.loaded, { count: projects.items.length })}
          label={intl.formatMessage(messages.loadMore)}
          hasMore={!!projects.nextCursor}
          loading={projects.loadingMore}
          onLoadMore={() => void projects.loadMore()}
        />
      )}
    </DataLayout>
  );
}
