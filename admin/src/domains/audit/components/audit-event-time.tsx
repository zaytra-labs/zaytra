"use client";

import { useIntl } from "react-intl";
import { Tooltip, TooltipContent, TooltipTrigger, cn } from "zaytra/admin";

export interface AuditEventTimeProps {
  timestamp: Date;
  /** The day is in the heading above, so only the time is shown. */
  timeOnly?: boolean;
  className?: string;
}

/** Time of an event with the full date in a tooltip. */
export function AuditEventTime({ timestamp, timeOnly = false, className }: AuditEventTimeProps) {
  const intl = useIntl();
  const compact = new Intl.DateTimeFormat(intl.locale, {
    ...(timeOnly ? {} : { dateStyle: "medium" }),
    timeStyle: "short",
  }).format(timestamp);
  const full = new Intl.DateTimeFormat(intl.locale, {
    dateStyle: "full",
    timeStyle: "long",
  }).format(timestamp);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <time
          className={cn("tabular-nums", className)}
          data-testid="audit-event-timestamp"
          dateTime={timestamp.toISOString()}
        >
          {compact}
        </time>
      </TooltipTrigger>
      <TooltipContent>{full}</TooltipContent>
    </Tooltip>
  );
}
