/**
 * @e2eScope Members
 * @e2e UI-mbrs — Add a member, change and revoke the role and remove the member
 * @e2e UI-mbrl — Give a revoked role back and protect the owner
 * @e2e UI-mbsf — Protect the own access and hide the actions from a member
 * @e2e UI-mbpg — Show a long member list in pages and load it again after a failure
 */
"use client";

import {
  LuCheck,
  LuChevronLeft,
  LuChevronRight,
  LuCircleMinus,
  LuEllipsis,
  LuPlus,
  LuShield,
  LuTrash2,
} from "react-icons/lu";
import { useIntl } from "react-intl";
import {
  ActionMenu,
  Avatar,
  AvatarFallback,
  AvatarImage,
  Badge,
  Button,
  DataTable,
  ErrorState,
  Section,
  Text,
  type ActionMenuItem,
} from "zaytra/admin";
import { getInitials } from "@/shared/utils/get-initials";
import type { MembersSectionProps, RosterMember } from "../../types";
import { getRoleByName, getUserDisplayName } from "../../utils";

const styles = {
  member: "flex min-w-0 items-center gap-3",
  copy: "flex min-w-0 flex-col",
  footer: "flex min-h-8 items-center justify-between gap-4 pt-4",
};

export function MembersSection({
  members,
  totalCount,
  error,
  previous,
  next,
  roles,
  loading = false,
  onInviteMember,
  onChangeRole,
  onRevokeRole,
  onRemoveMember,
}: MembersSectionProps) {
  const adminIntl = useIntl();
  const label = (id: string) =>
    adminIntl.formatMessage({ id: `admin.workspace.organization.page.membersSection.${id}` });

  const getMemberActions = (member: RosterMember): ActionMenuItem[] => {
    const roleItems: ActionMenuItem[] = roles.map((role) => ({
      key: role.id,
      label: role.displayName,
      extra: role.name === member.role ? <LuCheck className="size-4" /> : undefined,
      onClick: () => {
        if (role.name !== member.role) {
          onChangeRole(member.id, role.name);
        }
      },
    }));

    return [
      {
        key: "role",
        icon: <LuShield />,
        label: adminIntl.formatMessage({
          id: "admin.workspace.organization.page.membersSection.changeRole",
        }),
        children: roleItems,
      },
      {
        key: "revoke",
        icon: <LuCircleMinus />,
        label: adminIntl.formatMessage({
          id: "admin.workspace.organization.page.membersSection.revokeRole",
        }),
        disabled: !member.role || member.isOwner,
        onClick: () => onRevokeRole(member.user.id),
      },
      { type: "divider" },
      {
        key: "remove",
        icon: <LuTrash2 />,
        label: adminIntl.formatMessage({
          id: "admin.workspace.organization.page.membersSection.removeFromTeam",
        }),
        danger: true,
        disabled: member.isOwner,
        onClick: () => onRemoveMember(member.id),
      },
    ];
  };

  return (
    <Section
      variant="plain"
      title={label("teamMembers")}
      actions={
        <Button variant="outline" size="sm" type="button" onClick={onInviteMember}>
          <LuPlus aria-hidden />
          {label("addMember")}
        </Button>
      }
    >
      {error ? (
        <ErrorState description={error.message} testId="organization-members-error" />
      ) : (
        <>
          <DataTable
            label={label("teamMembers")}
            rows={members}
            rowKey={(member) => member.id}
            loading={loading}
            empty={label("noMembersFound")}
            columns={[
              {
                key: "member",
                label: label("member"),
                className: "w-1/2",
                render: (member) => {
                  const name = getUserDisplayName(member.user);
                  return (
                    <span className={styles.member}>
                      <Avatar className="size-8 flex-none">
                        <AvatarImage src={member.user.avatar?.url ?? undefined} alt="" />
                        <AvatarFallback className="text-xs text-muted-foreground">
                          {getInitials(name)}
                        </AvatarFallback>
                      </Avatar>
                      <span className={styles.copy}>
                        <Text strong truncate>
                          {name}
                        </Text>
                        <Text tone="secondary" truncate className="text-xs">
                          {member.user.email}
                        </Text>
                      </span>
                    </span>
                  );
                },
              },
              {
                key: "role",
                label: label("role"),
                render: (member) =>
                  member.isOwner ? (
                    <Badge>{label("owner")}</Badge>
                  ) : member.role ? (
                    <Badge variant="secondary">
                      {getRoleByName(roles, member.role)?.displayName || member.role}
                    </Badge>
                  ) : (
                    <Text tone="secondary">—</Text>
                  ),
              },
              {
                key: "actions",
                label: label("actions"),
                hideLabel: true,
                align: "end",
                className: "w-12",
                render: (member) => (
                  <ActionMenu
                    items={getMemberActions(member)}
                    disabled={member.isOwner}
                    align="end"
                  >
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      type="button"
                      disabled={member.isOwner}
                      aria-label={adminIntl.formatMessage(
                        { id: "admin.workspace.organization.page.membersSection.memberActions" },
                        { name: getUserDisplayName(member.user) },
                      )}
                    >
                      <LuEllipsis />
                    </Button>
                  </ActionMenu>
                ),
              },
            ]}
          />
          {loading ? null : (
            <div className={styles.footer}>
              <Text tone="secondary">
                {adminIntl.formatMessage(
                  { id: "admin.workspace.organization.page.membersSection.memberCount" },
                  { count: totalCount },
                )}
              </Text>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="icon-sm"
                  type="button"
                  disabled={!previous}
                  onClick={previous}
                  aria-label={adminIntl.formatMessage({
                    id: "admin.core.cursorPagination.previous",
                  })}
                >
                  <LuChevronLeft />
                </Button>
                <Button
                  variant="outline"
                  size="icon-sm"
                  type="button"
                  disabled={!next}
                  onClick={next}
                  aria-label={adminIntl.formatMessage({
                    id: "admin.core.cursorPagination.next",
                  })}
                >
                  <LuChevronRight />
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </Section>
  );
}
