/**
 * @e2eScope Audit log
 * @e2e UI-aorg — Open the history of an organization on its page
 */
"use client";
import { useState } from "react";
import { LuChevronRight } from "react-icons/lu";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "zaytra/admin";
import { FormattedMessage } from "react-intl";
import type { ApiAuditEntryWhereInput } from "@/graphql/types";
import { IntlScopeBoundary } from "@/localization";
import { useAuthorize } from "@/domains/workspace/hooks/use-authorize";
import { AuditTimeline } from "./audit-timeline";
import { HistoryFilters } from "./history-filters";

export function OrganizationHistory({ organizationId }: { organizationId: string }) {
  const { allowed } = useAuthorize({
    organizationId,
    domain: "org",
    resource: "org.audit",
    action: "read",
  });
  const [where, setWhere] = useState<ApiAuditEntryWhereInput>({});
  if (!allowed) {
    return null;
  }
  return (
    <IntlScopeBoundary scopes={["system"]}>
      <Collapsible>
        <CollapsibleTrigger className="group flex items-center gap-2 rounded-md py-1 text-left text-sm font-medium text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <LuChevronRight className="size-4 transition-transform duration-200 group-data-[state=open]:rotate-90" />
          <FormattedMessage
            id="admin.system.audit.organization"
            defaultMessage="Organization history"
          />
        </CollapsibleTrigger>
        <CollapsibleContent className="flex flex-col gap-4 pt-4">
          <HistoryFilters onChange={setWhere} />
          <AuditTimeline organization where={where} />
        </CollapsibleContent>
      </Collapsible>
    </IntlScopeBoundary>
  );
}
