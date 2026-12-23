"use client";

import { Fragment } from "react";
import Link from "next/link";
import { LuChevronRight } from "react-icons/lu";
import { useIntl } from "react-intl";
import { cn } from "zaytra/admin";
import type { ShellCrumb } from "./types";

const styles = {
  list: "m-0 flex min-w-0 list-none items-center gap-2 p-0 text-sm text-muted-foreground",
  item: "min-w-0 truncate",
  // A narrow screen has room only for the current page.
  ancestor: "hidden flex-none sm:block",
  separator: "hidden size-3.5 flex-none sm:block",
  link: "rounded-sm outline-none transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50",
  current: "text-foreground",
};

export function ShellBreadcrumbs({ crumbs }: { crumbs: readonly ShellCrumb[] }) {
  const intl = useIntl();
  if (!crumbs.length) {
    return null;
  }
  return (
    <nav
      aria-label={intl.formatMessage({ id: "admin.core.shell.breadcrumbs" })}
      className="min-w-0 flex-1"
      data-testid="shell-breadcrumbs"
    >
      <ol className={styles.list}>
        {crumbs.map((crumb, index) => {
          const current = index === crumbs.length - 1;
          return (
            <Fragment key={`${index}-${crumb.label}`}>
              {index > 0 ? (
                <li aria-hidden className={styles.separator}>
                  <LuChevronRight className="size-3.5" />
                </li>
              ) : null}
              <li
                aria-current={current ? "page" : undefined}
                className={cn(styles.item, current ? styles.current : styles.ancestor)}
              >
                {crumb.href && !current ? (
                  <Link href={crumb.href} className={styles.link}>
                    {crumb.label}
                  </Link>
                ) : (
                  crumb.label
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
