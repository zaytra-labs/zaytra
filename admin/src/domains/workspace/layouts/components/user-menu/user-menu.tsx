/**
 * @e2eScope Session
 * @e2e UI-ssmn — Name the account and open its pages
 */
"use client";

import { LuBuilding2, LuCircleUserRound, LuLogOut } from "react-icons/lu";
import { useRouter } from "next/navigation";

import { useSession, useSignOut } from "@/domains/auth";
import { FormattedMessage } from "react-intl";
import {
  Text,
  Avatar,
  AvatarFallback,
  AvatarImage,
  cn,
  ActionMenu,
  type ActionMenuItem,
} from "zaytra/admin";

const styles = {
  trigger: "ml-1 cursor-pointer",
  dropdownContent: "min-w-50",
  userEmail: "text-muted-foreground text-xs",
};

export function UserMenu() {
  const router = useRouter();
  const { user } = useSession();
  const { signOut } = useSignOut();

  const userName = user?.firstName
    ? `${user.firstName}${user.lastName ? ` ${user.lastName}` : ""}`
    : (user?.email ?? "User");
  const userEmail = user?.email ?? "";
  const initials = user?.firstName?.[0]?.toUpperCase() ?? user?.email?.[0]?.toUpperCase() ?? "U";

  const items: ActionMenuItem[] = [
    {
      key: "user-info",
      type: "group",
      label: (
        <div className="flex flex-col">
          <Text strong className="text-foreground">
            {userName}
          </Text>
          <Text className={styles.userEmail}>{userEmail}</Text>
        </div>
      ),
    },
    {
      type: "divider",
      key: "divider-1",
    },
    {
      key: "workspace",
      onClick: () => router.push("/workspace"),
      icon: <LuBuilding2 />,
      label: <FormattedMessage id="admin.workspace.userMenu.workspace" />,
    },
    {
      key: "account",
      onClick: () => router.push("/profile"),
      icon: <LuCircleUserRound />,
      label: <FormattedMessage id="admin.workspace.userMenu.account" />,
    },
    {
      type: "divider",
      key: "divider-2",
    },
    {
      key: "logout",
      onClick: () => signOut(),
      icon: <LuLogOut />,
      label: <FormattedMessage id="admin.workspace.userMenu.logout" />,
    },
  ];

  return (
    <ActionMenu items={items} contentClassName={styles.dropdownContent} align="end">
      <button
        type="button"
        className={cn(
          "rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
          styles.trigger,
        )}
        aria-label={userName}
        data-testid="workspace-user-menu"
      >
        <Avatar className="size-8 border">
          <AvatarImage src={user?.avatar?.url} />
          <AvatarFallback className="text-xs font-medium">{initials}</AvatarFallback>
        </Avatar>
      </button>
    </ActionMenu>
  );
}
