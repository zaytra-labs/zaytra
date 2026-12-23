import type { ReactNode } from "react";

import { cn, type BadgeVariant } from "zaytra/admin";

export interface TimelineItem {
  key: string;
  content: ReactNode;
  /** Dot color by status; `info` is the default */
  variant?: BadgeVariant;
  /** Replaces the dot */
  icon?: ReactNode;
  /** `false` renders no marker: the line passes through (section labels) */
  dot?: boolean;
  className?: string;
}

export interface TimelineProps {
  items: readonly TimelineItem[];
  className?: string;
  /** The line also runs above the first item, to the top of a clipping container */
  leadingLine?: boolean;
}

const dotColor: Partial<Record<BadgeVariant, string>> = {
  success: "border-success text-success",
  error: "border-destructive text-destructive",
  destructive: "border-destructive text-destructive",
  warning: "border-warning text-warning",
  info: "border-info text-info",
  muted: "border-muted-foreground/50 text-muted-foreground",
  default: "border-primary text-primary",
};

/** Vertical list of events: a line on the start side, a status dot or an icon per item. */
export function Timeline({ items, className, leadingLine = false }: TimelineProps) {
  return (
    <ol className={cn("m-0 list-none p-0", className)}>
      {items.map((item, index) => {
        const last = index === items.length - 1;
        return (
          <li key={item.key} className={cn("relative ps-6.5", !last && "pb-5", item.className)}>
            {leadingLine && index === 0 ? (
              <span
                aria-hidden
                className="absolute start-[4px] bottom-[calc(100%-10px)] h-screen border-s-2 border-border"
              />
            ) : null}
            {!last ? (
              <span
                aria-hidden
                className={cn(
                  "absolute start-[4px] border-s-2 border-border",
                  item.dot === false ? "top-0 h-full" : "top-[10px] h-[calc(100%-10px)]",
                )}
              />
            ) : null}
            {item.dot === false ? null : item.icon ? (
              <span
                aria-hidden
                className={cn(
                  "absolute start-[5px] top-[5.5px] flex size-4 -translate-x-1/2 items-center justify-center bg-transparent rtl:translate-x-1/2 [&_svg]:size-4",
                  dotColor[item.variant ?? "info"],
                )}
              >
                {item.icon}
              </span>
            ) : (
              <span
                aria-hidden
                className={cn(
                  "absolute start-0 top-[5.5px] size-2.5 rounded-full border-[3px] bg-background",
                  dotColor[item.variant ?? "info"],
                )}
              />
            )}
            <div className="min-w-0 text-sm leading-[1.5715]">{item.content}</div>
          </li>
        );
      })}
    </ol>
  );
}
