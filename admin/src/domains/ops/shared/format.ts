import { formatBytes } from "@/shared/utils/format-bytes";
import type { OperationsUnit, OpsOperationsTerm } from "@/graphql/ops-types";

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

function parse(value?: string | null) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

/** Ops shows times in UTC, as the API stores them. */
export function formatDate(value?: string | null) {
  const date = parse(value);
  return date ? dateFormat.format(date) : "—";
}

/** A UTC moment for a column that names the zone; the year is shown only when it is another one. */
export function formatMoment(value?: string | null, { seconds = false } = {}) {
  const date = parse(value);
  if (!date) {
    return "—";
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: date.getUTCFullYear() === new Date().getUTCFullYear() ? undefined : "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: seconds ? "2-digit" : undefined,
    hourCycle: "h23",
    timeZone: "UTC",
  }).format(date);
}

/** A moment with its zone. */
export function formatDateTime(value?: string | null, options?: { seconds?: boolean }) {
  return parse(value) ? formatMoment(value, options) + " UTC" : "—";
}

const AGE_UNITS = [
  { label: "d", seconds: 86400 },
  { label: "h", seconds: 3600 },
  { label: "min", seconds: 60 },
  { label: "s", seconds: 1 },
] as const;

/** Age of an observation in its largest whole unit, for example "2 min". */
export function formatAge(value: string | number, now: number) {
  const seconds = Math.max(0, Math.round((now - new Date(value).getTime()) / 1000));
  const unit = AGE_UNITS.find((item) => seconds >= item.seconds) ?? AGE_UNITS[3];
  return Math.floor(seconds / unit.seconds) + " " + unit.label;
}

/** Display units for byte limits, largest first. */
export const BYTE_UNITS = [
  { label: "TB", factor: 1024 ** 4 },
  { label: "GB", factor: 1024 ** 3 },
  { label: "MB", factor: 1024 ** 2 },
  { label: "KB", factor: 1024 },
  { label: "B", factor: 1 },
] as const;

export function formatAmount(value: number | null | undefined, unit?: OperationsUnit | null) {
  if (value === null || value === undefined) {
    return "—";
  }
  return unit === "bytes" ? formatBytes(value, numberFormat.format) : numberFormat.format(value);
}

type TermLike = Pick<OpsOperationsTerm, "kind" | "mode" | "value" | "unit" | "enabled">;

/** The value of a term without its enforcement. */
export function formatTermValue(term?: TermLike | null) {
  if (!term) {
    return "—";
  }
  if (term.kind === "GATE") {
    return term.enabled ? "On" : "Off";
  }
  return term.mode === "UNLIMITED" ? "Unlimited" : formatAmount(term.value, term.unit);
}

/** One term as an operator reads it: the value and the enforcement at it. */
export function formatTerm(term?: TermLike | null) {
  return formatTermValue(term) + (term?.mode === "HARD" ? " · Hard" : "");
}

type TermTerms = Pick<TermLike, "mode" | "value" | "enabled">;

export function sameTerm(left?: TermTerms | null, right?: TermTerms | null) {
  return (
    (left?.mode ?? null) === (right?.mode ?? null) &&
    (left?.value ?? null) === (right?.value ?? null) &&
    (left?.enabled ?? null) === (right?.enabled ?? null)
  );
}

/** The largest byte unit that shows `value` as a whole number, so editing starts exact. */
export function byteFactor(value: number | null | undefined) {
  const unit =
    value === null || value === undefined || value === 0
      ? BYTE_UNITS[2]
      : (BYTE_UNITS.find((item) => value % item.factor === 0) ?? BYTE_UNITS[4]);
  return unit.factor;
}
