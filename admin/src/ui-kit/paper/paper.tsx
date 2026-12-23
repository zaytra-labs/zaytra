import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "zaytra/admin";

const styles = {
  paper: "p-4 box-border rounded-lg bg-card shadow-xs border border-border w-full",
};

interface IPaperProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  className?: string;
}

export const Paper = ({ children, className, ...rest }: IPaperProps) => {
  return (
    <div className={cn(styles.paper, className)} {...rest}>
      {children}
    </div>
  );
};

export type { IPaperProps };
