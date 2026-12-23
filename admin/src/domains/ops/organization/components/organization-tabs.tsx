"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useIntl } from "react-intl";
import { cn } from "zaytra/admin";

const messages = {
  sections: { id: "admin.ops.organization.sections", defaultMessage: "Organization sections" },
  lifecycle: { id: "admin.ops.organization.lifecycleTab", defaultMessage: "Lifecycle and billing" },
  limits: { id: "admin.ops.organization.limitsTab", defaultMessage: "Limits and usage" },
};

/** Links between the lifecycle and the limits page of one organization. */
export function OrganizationTabs({ organizationId }: { organizationId: string }) {
  const intl = useIntl();
  const pathname = usePathname() ?? "";
  const base = "/organizations/" + encodeURIComponent(organizationId);
  const tabs = [
    { href: base, label: intl.formatMessage(messages.lifecycle) },
    { href: base + "/limits", label: intl.formatMessage(messages.limits) },
  ];
  return (
    <nav
      aria-label={intl.formatMessage(messages.sections)}
      className="flex gap-5 border-b border-border"
    >
      {tabs.map((tab) => {
        const active = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 py-2 text-sm font-medium outline-none focus-visible:rounded-sm focus-visible:ring-[3px] focus-visible:ring-ring/50",
              active
                ? "border-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
