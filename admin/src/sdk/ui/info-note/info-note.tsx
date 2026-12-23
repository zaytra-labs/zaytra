"use client";

import type { ReactNode } from "react";
import { LuInfo } from "react-icons/lu";

import { Alert, AlertTitle } from "../shadcn";

export interface InfoNoteProps {
  children: ReactNode;
  /** Defaults to the info icon */
  icon?: ReactNode;
  className?: string;
}

export function InfoNote({ children, icon = <LuInfo aria-hidden />, className }: InfoNoteProps) {
  return (
    <Alert role="note" className={className}>
      {icon}
      <AlertTitle>{children}</AlertTitle>
    </Alert>
  );
}
