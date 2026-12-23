"use client";

import { useState, type ReactNode } from "react";
import { LuChevronLeft as LeftOutlined, LuChevronRight as RightOutlined } from "react-icons/lu";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "zaytra/admin";

// ============================================================================
// Types
// ============================================================================

export interface IMenuLevel {
  key: string;
  label: ReactNode;
  icon?: ReactNode;
  /** If provided without children, acts as a leaf item */
  onClick?: () => void;
  children?: Array<{
    key: string;
    label: string;
    onClick: () => void;
  }>;
}

interface INavigableDropdownProps {
  levels: IMenuLevel[];
  children: ReactNode;
  testId?: string;
}

// ============================================================================
// Component
// ============================================================================

/** Two-level menu: an item with children opens its list in place, with a back row on top. */
export const NavigableDropdown = ({ levels, children, testId }: INavigableDropdownProps) => {
  const [open, setOpen] = useState(false);
  const [activeParent, setActiveParent] = useState<string | null>(null);

  const activeLevel = levels.find((l) => l.key === activeParent);
  const showChildren = Boolean(activeLevel?.children?.length);

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setActiveParent(null);
        }
      }}
    >
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="min-w-35"
        data-testid={showChildren && testId ? `${testId}-children` : undefined}
      >
        {showChildren && activeLevel ? (
          <>
            <DropdownMenuItem
              className="font-medium"
              onSelect={(event) => {
                event.preventDefault();
                setActiveParent(null);
              }}
            >
              <LeftOutlined className="size-3" />
              <span>{activeLevel.label}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <div className="max-h-60 overflow-y-auto">
              {(activeLevel.children ?? []).map((child) => (
                <DropdownMenuItem
                  key={child.key}
                  className="truncate"
                  data-testid={testId ? `${testId}-child-${child.key}` : undefined}
                  onSelect={() => {
                    child.onClick();
                    setActiveParent(null);
                  }}
                >
                  {child.label}
                </DropdownMenuItem>
              ))}
            </div>
          </>
        ) : (
          levels.map((level) => {
            const hasChildren = Boolean(level.children?.length);
            return (
              <DropdownMenuItem
                key={level.key}
                data-testid={testId ? `${testId}-option-${level.key}` : undefined}
                onSelect={(event) => {
                  if (hasChildren) {
                    event.preventDefault();
                    setActiveParent(level.key);
                  } else {
                    level.onClick?.();
                  }
                }}
              >
                {level.icon}
                <span className="flex-1">{level.label}</span>
                {hasChildren ? <RightOutlined className="size-3 opacity-50" /> : null}
              </DropdownMenuItem>
            );
          })
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
