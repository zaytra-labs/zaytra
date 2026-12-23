/**
 * @e2eScope Ops access
 * @e2e UI-opnv — Open every section of Ops with every operator role
 */
"use client";

import { usePathname } from "next/navigation";
import { LuPuzzle } from "react-icons/lu";
import { useIntl } from "react-intl";
import { createNavGroups, type ShellNavGroup } from "@/layouts/shell";
import { formatAdminMessage } from "@/localization";
import { usePathParams, useSidebarItems, type SidebarItem } from "@/registry";
import { extensionPath, useOperatorPlacements } from "../extensions/operator-extensions";
import { useOperatorSession } from "../session/operator-session";

const messages = {
  extensions: { id: "admin.ops.shell.extensions", defaultMessage: "Extensions" },
};

/**
 * Ops navigation: the registry's items for the Ops surface, without items whose capability the
 * operator lacks, and the `platform.navigation` contributions of services.
 */
export function useOpsNavigation(): ShellNavGroup[] {
  const intl = useIntl();
  const pathname = usePathname() ?? "";
  const { resolvePath } = usePathParams();
  const domains = useSidebarItems();
  const { can } = useOperatorSession();
  const contributions = useOperatorPlacements("platform.navigation");
  const allowed = (item: SidebarItem) => !item.capability || can(item.capability);

  const groups = createNavGroups(
    domains.map((domain) => ({ ...domain, children: domain.children?.filter(allowed) })),
    { pathname, resolvePath, formatLabel: (label) => formatAdminMessage(intl, label) },
  );
  if (!contributions.length) {
    return groups;
  }
  return [
    ...groups,
    {
      key: "ops-extensions",
      label: intl.formatMessage(messages.extensions),
      items: contributions.map((item) => {
        const href = extensionPath(item);
        return {
          key: item.key,
          label: item.slot.label ?? item.descriptor.displayName,
          href,
          icon: <LuPuzzle />,
          active: pathname === href,
        };
      }),
    },
  ];
}
