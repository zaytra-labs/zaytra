import type { ReactNode } from "react";
import { Button, cn, Text } from "zaytra/admin";

export interface LoadMoreProps {
  /** Number of loaded rows, for example "8 organizations loaded" */
  summary?: ReactNode;
  label: ReactNode;
  hasMore: boolean;
  loading?: boolean;
  onLoadMore: () => void;
  className?: string;
  "data-testid"?: string;
}

/** Footer of a list that loads the next page below the current one. */
export function LoadMore({
  summary,
  label,
  hasMore,
  loading,
  onLoadMore,
  className,
  "data-testid": testId,
}: LoadMoreProps) {
  if (!hasMore && !summary) {
    return null;
  }
  return (
    <div className={cn("flex min-h-8 items-center justify-between gap-4 pt-4", className)}>
      <Text tone="secondary">{summary}</Text>
      {hasMore ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          loading={loading}
          onClick={onLoadMore}
          data-testid={testId}
        >
          {label}
        </Button>
      ) : null}
    </div>
  );
}
