/**
 * @e2eScope Ops operators
 * @e2e UI-oopr — Invite, cancel and revoke operators; a limited role sees only its access
 * @e2e UI-oblk — Block a platform user and remove the block
 * @e2e UI-opcp — Show the own capabilities and only the allowed controls
 * @e2e UI-opiv — Validate an operator invitation and explain a refusal
 * @e2e UI-opex — Mark the own and the expired access and ask before a revocation
 */
"use client";

import { useState } from "react";
import { LuCheck, LuCircleMinus, LuLock, LuPlus, LuX } from "react-icons/lu";
import { useIntl } from "react-intl";
import {
  Badge,
  Button,
  InfoNote,
  Input,
  Section,
  TableCell,
  TableRow,
  useConfirm,
  useToast,
} from "zaytra/admin";
import { DataLayout } from "@/layouts/data";
import { LoadMore } from "@/ui-kit/cursor-pagination";
import { OpsErrorState, useOpsErrorText } from "../../shared/components/ops-error";
import { CellText, OpsTable } from "../../shared/components/ops-table";
import { formatDateTime } from "../../shared/format";
import { useOperatorSession } from "../../shared/session/operator-session";
import { useInviteOperatorModal } from "../../modals";
import { useOperatorCommands, useOperators } from "../hooks";
import { BUILT_IN_ROLE_NAMES, BUILT_IN_ROLES, CAPABILITY_DESCRIPTIONS } from "../lib";

const messages = {
  title: { id: "admin.ops.operators.title", defaultMessage: "Operators" },
  description: {
    id: "admin.ops.operators.description",
    defaultMessage:
      "People with a role on this installation. There is always at least one Owner, and only an Owner manages operators.",
  },
  invite: { id: "admin.ops.operators.invite", defaultMessage: "Invite operator" },
  yourAccess: { id: "admin.ops.operators.yourAccess", defaultMessage: "Your access" },
  yourAccessDescription: {
    id: "admin.ops.operators.yourAccessDescription",
    defaultMessage: "Your role and the capabilities it grants on this installation.",
  },
  capabilities: {
    id: "admin.ops.operators.capabilities",
    defaultMessage: "{count, plural, one {# capability} other {# capabilities}}",
  },
  list: { id: "admin.ops.operators.list", defaultMessage: "Operators" },
  listDescription: {
    id: "admin.ops.operators.listDescription",
    defaultMessage: "Shown by platform user ID.",
  },
  userId: { id: "admin.ops.operators.userId", defaultMessage: "User ID" },
  role: { id: "admin.ops.operators.role", defaultMessage: "Role" },
  purpose: { id: "admin.ops.operators.purpose", defaultMessage: "Purpose" },
  approvedBy: { id: "admin.ops.operators.approvedBy", defaultMessage: "Approved by" },
  access: { id: "admin.ops.operators.access", defaultMessage: "Access until" },
  permanent: { id: "admin.ops.operators.permanent", defaultMessage: "Permanent" },
  expired: { id: "admin.ops.operators.expired", defaultMessage: "Expired" },
  you: { id: "admin.ops.operators.you", defaultMessage: "You" },
  selfRevoke: {
    id: "admin.ops.operators.selfRevoke",
    defaultMessage: "You cannot revoke yourself",
  },
  revoke: { id: "admin.ops.operators.revoke", defaultMessage: "Revoke" },
  revokeTitle: { id: "admin.ops.operators.revokeTitle", defaultMessage: "Revoke {userId}?" },
  revokeText: {
    id: "admin.ops.operators.revokeText",
    defaultMessage:
      "Their Ops sessions close at once. Their Admin session and memberships are not affected.",
  },
  lastOwner: {
    id: "admin.ops.operators.lastOwner",
    defaultMessage: "The last Owner cannot be revoked.",
  },
  revokeConfirm: { id: "admin.ops.operators.revokeConfirm", defaultMessage: "Revoke access" },
  revoked: { id: "admin.ops.operators.revoked", defaultMessage: "Access revoked" },
  pending: { id: "admin.ops.operators.pending", defaultMessage: "Pending invitation" },
  pendingDescription: {
    id: "admin.ops.operators.pendingDescription",
    defaultMessage: "Cancel an invitation that has not been accepted yet. An accepted role stays.",
  },
  cancelInvitation: {
    id: "admin.ops.operators.cancelInvitation",
    defaultMessage: "Cancel invitation",
  },
  cancelled: { id: "admin.ops.operators.cancelled", defaultMessage: "Invitation cancelled" },
  block: { id: "admin.ops.operators.block", defaultMessage: "Block a platform user" },
  blockDescription: {
    id: "admin.ops.operators.blockDescription",
    defaultMessage: "Blocking stops sign-in to the Admin and to Ops. You cannot block yourself.",
  },
  blockUser: { id: "admin.ops.operators.blockUser", defaultMessage: "Block user" },
  blockTitle: { id: "admin.ops.operators.blockTitle", defaultMessage: "Block {userId}?" },
  blockText: {
    id: "admin.ops.operators.blockText",
    defaultMessage: "Their sessions end and they cannot sign in until they are unblocked.",
  },
  unblock: { id: "admin.ops.operators.unblock", defaultMessage: "Unblock" },
  blocked: { id: "admin.ops.operators.blocked", defaultMessage: "User blocked" },
  unblocked: { id: "admin.ops.operators.unblocked", defaultMessage: "User unblocked" },
  roles: { id: "admin.ops.operators.roles", defaultMessage: "Built-in roles" },
  rolesDescription: {
    id: "admin.ops.operators.rolesDescription",
    defaultMessage:
      "Read-only. Services can grant extra capabilities to these roles and to custom roles.",
  },
  capability: { id: "admin.ops.operators.capability", defaultMessage: "Capability" },
  granted: { id: "admin.ops.operators.granted", defaultMessage: "Granted" },
  actions: { id: "admin.ops.operators.actions", defaultMessage: "Actions" },
  loadMore: { id: "admin.ops.operators.loadMore", defaultMessage: "Load more" },
  managersOnly: {
    id: "admin.ops.operators.managersOnly",
    defaultMessage: "Only an Owner sees and manages the operator list.",
  },
};

export default function OperatorsPage() {
  const intl = useIntl();
  const toast = useToast();
  const confirm = useConfirm();
  const errorText = useOpsErrorText();
  const { operator, can } = useOperatorSession();
  const manage = can("operators:manage");
  const list = useOperators({ skip: !manage });
  const { operators, loading, error, refetch } = list;
  const commands = useOperatorCommands();
  const { push: openInvite } = useInviteOperatorModal();
  const [pendingUser, setPendingUser] = useState("");
  const [blockUser, setBlockUser] = useState("");
  const capabilities = operator?.capabilities ?? [];
  const self = operator?.userId;
  const blockTarget = blockUser.trim();

  const run = async (action: () => Promise<void>, done: string, after?: () => void) => {
    try {
      await action();
    } catch (failure) {
      toast.error(errorText(failure));
      return;
    }
    toast.success(intl.formatMessage({ id: done }));
    after?.();
  };

  return (
    <DataLayout
      name="ops-operators"
      title={intl.formatMessage(messages.title)}
      description={intl.formatMessage(messages.description)}
      loading={loading}
      extra={
        manage && (
          <Button type="button" variant="outline" onClick={() => openInvite({})}>
            <LuPlus aria-hidden />
            {intl.formatMessage(messages.invite)}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-6">
        <Section
          title={
            <span className="flex items-center gap-2">
              {intl.formatMessage(messages.yourAccess)}
              <Badge>{operator?.role}</Badge>
              <Badge variant="secondary">
                {intl.formatMessage(messages.capabilities, { count: capabilities.length })}
              </Badge>
            </span>
          }
          description={intl.formatMessage(messages.yourAccessDescription)}
        >
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {capabilities.map((capability) => (
              <li key={capability}>
                <Badge variant="outline" className="font-mono font-normal">
                  {capability}
                </Badge>
              </li>
            ))}
          </ul>
        </Section>
        <Section
          variant="plain"
          title={intl.formatMessage(messages.list)}
          description={intl.formatMessage(messages.listDescription)}
          flush
        >
          {!manage ? (
            <p className="m-0 p-4 text-sm text-muted-foreground">
              {intl.formatMessage(messages.managersOnly)}
            </p>
          ) : error ? (
            <OpsErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <OpsTable
              columns={[
                { key: "user", label: intl.formatMessage(messages.userId) },
                { key: "role", label: intl.formatMessage(messages.role) },
                { key: "purpose", label: intl.formatMessage(messages.purpose) },
                { key: "approvedBy", label: intl.formatMessage(messages.approvedBy) },
                { key: "access", label: intl.formatMessage(messages.access) },
                { key: "actions", label: intl.formatMessage(messages.actions), hidden: true },
              ]}
            >
              {operators.map((row) => (
                <TableRow key={row.userId}>
                  <TableCell>
                    <span className="font-mono text-xs">{row.userId}</span>
                    {row.userId === self && (
                      <Badge variant="secondary" className="ml-2">
                        {intl.formatMessage(messages.you)}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={row.userId === self ? "default" : "secondary"}>
                      {row.role}
                    </Badge>
                  </TableCell>
                  <TableCell>{row.purpose}</TableCell>
                  <TableCell>
                    <span className="font-mono text-xs">{row.approvedBy}</span>
                  </TableCell>
                  <TableCell>
                    {row.expired ? (
                      <Badge variant="muted">{intl.formatMessage(messages.expired)}</Badge>
                    ) : row.expiresAt ? (
                      formatDateTime(row.expiresAt)
                    ) : (
                      intl.formatMessage(messages.permanent)
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {row.userId === self ? (
                      <span className="text-xs text-muted-foreground">
                        {intl.formatMessage(messages.selfRevoke)}
                      </span>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          void confirm({
                            kind: "destructive",
                            title: intl.formatMessage(messages.revokeTitle, { userId: row.userId }),
                            content: (
                              <div className="flex flex-col gap-4">
                                {intl.formatMessage(messages.revokeText)}
                                <InfoNote>{intl.formatMessage(messages.lastOwner)}</InfoNote>
                              </div>
                            ),
                            okText: intl.formatMessage(messages.revokeConfirm),
                            onConfirm: async () => {
                              await commands.revokeOperator(row.userId);
                              toast.success(intl.formatMessage(messages.revoked));
                            },
                          })
                        }
                      >
                        <LuCircleMinus aria-hidden />
                        {intl.formatMessage(messages.revoke)}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </OpsTable>
          )}
        </Section>
        {manage && list.hasMore && (
          <LoadMore
            className="-mt-6"
            label={intl.formatMessage(messages.loadMore)}
            hasMore
            loading={list.loadingMore}
            onLoadMore={() => void list.loadMore()}
          />
        )}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {manage && (
            <Section
              title={intl.formatMessage(messages.pending)}
              description={intl.formatMessage(messages.pendingDescription)}
            >
              <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(
                    () => commands.cancelInvitation(pendingUser.trim()),
                    messages.cancelled.id,
                    () => setPendingUser(""),
                  );
                }}
              >
                <label className="flex min-w-48 flex-1 flex-col gap-1.5 text-sm font-medium">
                  {intl.formatMessage(messages.userId)}
                  <Input
                    className="font-mono"
                    value={pendingUser}
                    onChange={(event) => setPendingUser(event.target.value)}
                  />
                </label>
                <Button
                  type="submit"
                  variant="outline"
                  disabled={!pendingUser.trim()}
                  loading={commands.cancelling}
                >
                  {commands.cancelling ? null : <LuX aria-hidden />}
                  {intl.formatMessage(messages.cancelInvitation)}
                </Button>
              </form>
            </Section>
          )}
          {can("users:block") && (
            <Section
              title={intl.formatMessage(messages.block)}
              description={intl.formatMessage(messages.blockDescription)}
            >
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex min-w-48 flex-1 flex-col gap-1.5 text-sm font-medium">
                  {intl.formatMessage(messages.userId)}
                  <Input
                    className="font-mono"
                    value={blockUser}
                    onChange={(event) => setBlockUser(event.target.value)}
                  />
                </label>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!blockTarget || blockTarget === self}
                  loading={commands.blocking}
                  onClick={() =>
                    void run(
                      () => commands.setUserBlocked(blockTarget, false),
                      messages.unblocked.id,
                    )
                  }
                >
                  {intl.formatMessage(messages.unblock)}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={!blockTarget || blockTarget === self}
                  onClick={() =>
                    void confirm({
                      kind: "destructive",
                      title: intl.formatMessage(messages.blockTitle, { userId: blockTarget }),
                      content: intl.formatMessage(messages.blockText),
                      okText: intl.formatMessage(messages.blockUser),
                      onConfirm: async () => {
                        await commands.setUserBlocked(blockTarget, true);
                        toast.success(intl.formatMessage(messages.blocked));
                      },
                    })
                  }
                >
                  <LuLock aria-hidden />
                  {intl.formatMessage(messages.blockUser)}
                </Button>
              </div>
            </Section>
          )}
        </div>
        <Section
          variant="plain"
          title={intl.formatMessage(messages.roles)}
          description={intl.formatMessage(messages.rolesDescription)}
          flush
        >
          <OpsTable
            columns={[
              {
                key: "capability",
                label: intl.formatMessage(messages.capability),
                className: "w-[52%]",
              },
              ...BUILT_IN_ROLE_NAMES.map((role) => ({ key: role, label: role })),
            ]}
          >
            {(BUILT_IN_ROLES.get("Owner") ?? []).map((capability) => (
              <TableRow key={capability}>
                <TableCell>
                  <CellText
                    mono
                    title={capability}
                    sub={
                      CAPABILITY_DESCRIPTIONS[capability] &&
                      intl.formatMessage(CAPABILITY_DESCRIPTIONS[capability])
                    }
                  />
                </TableCell>
                {BUILT_IN_ROLE_NAMES.map((role) => (
                  <TableCell key={role}>
                    {BUILT_IN_ROLES.get(role)?.includes(capability) ? (
                      <LuCheck
                        className="size-4 text-success"
                        role="img"
                        aria-label={intl.formatMessage(messages.granted)}
                      />
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </OpsTable>
        </Section>
      </div>
    </DataLayout>
  );
}
