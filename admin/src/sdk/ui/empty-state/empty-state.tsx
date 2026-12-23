"use client";

import type { ReactNode } from "react";

import { cn, Text } from "../shadcn";

const styles = {
  root: "min-h-20 p-6 flex flex-col items-center justify-center gap-2 text-center",
  card: "rounded-xl border border-dashed border-border bg-card",
  clickable:
    "cursor-pointer transition-colors duration-200 hover:border-primary hover:bg-[color-mix(in_srgb,_color-mix(in_oklab,_var(--primary)_5%,_transparent)_50%,_var(--card))] focus-visible:[outline:2px_solid_var(--primary)] focus-visible:outline-offset-[2px]",
  icon: "flex items-center justify-center text-muted-foreground text-2xl leading-none",
  heading: "text-2xl leading-8 tracking-tight",
  action: "mt-1",
};

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  /** Button or link below the text */
  action?: ReactNode;
  /** The same action as the section's add or edit button */
  onClick?: () => void;
  /** Title in the size of a page title; by default only a card with a description or an action has it */
  heading?: boolean;
  /** No border or background, for an empty state inside another surface */
  variant?: "card" | "plain";
  className?: string;
  testId?: string;
  /** Announce appearance as `role="status"` (search or filter result); no role by default */
  live?: boolean;
}

export function EmptyState({
  title,
  description,
  icon,
  action,
  onClick,
  variant = "card",
  heading = variant === "card" && Boolean(description || action),
  live = false,
  className,
  testId,
}: EmptyStateProps) {
  return (
    <div
      role={onClick ? "button" : live ? "status" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (event) => {
              if (
                event.target === event.currentTarget &&
                (event.key === "Enter" || event.key === " ")
              ) {
                event.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      data-testid={testId}
      className={cn(
        styles.root,
        variant === "card" && styles.card,
        onClick && styles.clickable,
        className,
      )}
    >
      {icon && (
        <div className={styles.icon} aria-hidden>
          {icon}
        </div>
      )}
      {heading || description || action ? (
        <Text strong className={cn(heading && styles.heading)}>
          {title}
        </Text>
      ) : (
        <Text tone="secondary">{title}</Text>
      )}
      {description && <Text tone="secondary">{description}</Text>}
      {action && (
        <div
          className={styles.action}
          onClick={onClick ? (event) => event.stopPropagation() : undefined}
        >
          {action}
        </div>
      )}
    </div>
  );
}
