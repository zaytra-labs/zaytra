import type { ReactNode } from "react";

import { cn } from "../shadcn";

export interface RecordField {
  label: ReactNode;
  value: ReactNode;
}

export interface RecordFieldsProps {
  items: readonly RecordField[];
  className?: string;
}

/** Read-only fields of a record: a column of labels and the values next to them. */
export function RecordFields({ items, className }: RecordFieldsProps) {
  return (
    <dl className={cn("m-0 flex flex-col gap-4", className)}>
      {items.map((item, index) => (
        <div
          key={index}
          className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[184px_minmax(0,1fr)]"
        >
          <dt className="text-muted-foreground">{item.label}</dt>
          <dd className="m-0 min-w-0 break-words">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
