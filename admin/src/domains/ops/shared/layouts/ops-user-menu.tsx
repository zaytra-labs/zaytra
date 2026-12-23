/**
 * @e2eScope Ops access
 * @e2e UI-opso — Show the role of the session and sign out
 */
"use client";

import { LuLogOut } from "react-icons/lu";
import { useIntl } from "react-intl";
import { ActionMenu, Avatar, AvatarFallback, Text } from "zaytra/admin";
import { useSignOut } from "@/domains/auth/hooks/use-sign-out";
import { useOperatorSession } from "../session/operator-session";

const messages = {
  menu: { id: "admin.ops.shell.userMenu", defaultMessage: "Operator menu" },
  session: { id: "admin.ops.shell.session", defaultMessage: "{role} · Ops session" },
  signOut: { id: "admin.ops.shell.signOut", defaultMessage: "Sign out" },
};

/** The signed-in operator and the end of the Ops session. */
export function OpsUserMenu() {
  const intl = useIntl();
  const { operator } = useOperatorSession();
  const { signOut, loading } = useSignOut();

  return (
    <ActionMenu
      align="end"
      contentClassName="min-w-55"
      items={[
        {
          type: "group",
          key: "operator",
          label: (
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate font-mono text-xs text-foreground">{operator?.userId}</span>
              <Text tone="secondary" className="text-xs">
                {intl.formatMessage(messages.session, { role: operator?.role ?? "" })}
              </Text>
            </span>
          ),
        },
        { type: "divider", key: "divider" },
        {
          key: "sign-out",
          icon: <LuLogOut />,
          label: intl.formatMessage(messages.signOut),
          disabled: loading,
          onClick: () => void signOut(),
        },
      ]}
    >
      <button
        type="button"
        aria-label={intl.formatMessage(messages.menu)}
        data-testid="ops-user-menu"
        className="ml-1 cursor-pointer rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <Avatar className="border">
          <AvatarFallback className="text-muted-foreground">
            {operator?.role.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
      </button>
    </ActionMenu>
  );
}
