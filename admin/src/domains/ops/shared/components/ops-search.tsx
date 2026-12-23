"use client";

import { useEffect, useState } from "react";
import { LuSearch } from "react-icons/lu";
import { Input } from "zaytra/admin";

/**
 * The value once typing pauses. Directory and run reads are audited or scan a history, so a list is
 * not asked on every key.
 */
export function useSettled<T>(value: T) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), 300);
    return () => window.clearTimeout(timer);
  }, [value]);
  return settled;
}

/** Search field over a list. */
export function OpsSearch({
  label,
  value,
  onChange,
}: {
  /** Placeholder and accessible name. */
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative w-full max-w-80">
      <Input
        type="search"
        className="pr-9"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <LuSearch
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
}
