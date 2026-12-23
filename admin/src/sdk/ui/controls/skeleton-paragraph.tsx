import { Skeleton } from "../shadcn/skeleton";
import { cn } from "../shadcn/utils";

export interface SkeletonParagraphProps {
  /** Number of text lines */
  rows?: number;
  /** A wider heading bar above the lines */
  title?: boolean;
  className?: string;
  "data-testid"?: string;
}

/** Loading placeholder of a text block: an optional title bar and lines, the last one shorter. */
export function SkeletonParagraph({
  rows = 3,
  title = true,
  className,
  "data-testid": testId,
}: SkeletonParagraphProps) {
  return (
    <div
      className={cn("flex w-full flex-col gap-3", className)}
      data-testid={testId}
      aria-busy="true"
    >
      {title ? <Skeleton className="h-4 w-2/5" /> : null}
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton
          key={index}
          className={cn("h-4 w-full", index === rows - 1 && rows > 1 && "w-3/5")}
        />
      ))}
    </div>
  );
}
