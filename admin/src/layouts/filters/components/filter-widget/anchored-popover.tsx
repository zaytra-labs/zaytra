"use client";

import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { Popover, PopoverAnchor, PopoverContent, cn } from "zaytra/admin";

/** The popup does not take focus from the field: items are selected with virtual focus. */
const keepFieldFocus = (event: MouseEvent) => event.preventDefault();

export interface IAnchoredPopoverProps {
  open: boolean;
  content: ReactNode;
  /** The anchor element (a field or the filter bar); the popup opens below its start edge */
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/**
 * Popup controlled by field focus, without its own trigger: it neither moves focus on open nor
 * closes itself on outside clicks; the owner closes it on blur.
 */
export function AnchoredPopover({
  open,
  content,
  children,
  className,
  style,
}: IAnchoredPopoverProps) {
  return (
    <Popover open={open}>
      <PopoverAnchor asChild>{children}</PopoverAnchor>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={4}
        className={cn("w-auto p-2", className)}
        style={style}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onMouseDown={keepFieldFocus}
      >
        {content}
      </PopoverContent>
    </Popover>
  );
}
