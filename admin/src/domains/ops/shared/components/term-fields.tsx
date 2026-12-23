"use client";

import { useIntl } from "react-intl";
import { SelectField } from "zaytra/admin";
import type { OperationsMode } from "@/graphql/ops-types";
import { termProblem, type EditableLimit, type TermDraft } from "../terms";
import { AmountInput } from "./amount-input";

const UNSET = "UNSET";

const messages = {
  mode: { id: "admin.ops.term.modeFor", defaultMessage: "Mode for {key}" },
  value: { id: "admin.ops.term.valueFor", defaultMessage: "Value for {key}" },
  hard: { id: "admin.ops.term.hard", defaultMessage: "Hard" },
  unlimited: { id: "admin.ops.term.unlimited", defaultMessage: "Unlimited" },
  on: { id: "admin.ops.term.on", defaultMessage: "On" },
  off: { id: "admin.ops.term.off", defaultMessage: "Off" },
  noValue: { id: "admin.ops.term.noValue", defaultMessage: "No value" },
  required: { id: "admin.ops.term.valueRequired", defaultMessage: "Enter a value" },
  range: { id: "admin.ops.term.valueRange", defaultMessage: "Out of the range the limit allows" },
};

/** Text of the enforcement of a term. */
export function useModeLabel() {
  const intl = useIntl();
  return (mode: OperationsMode) =>
    intl.formatMessage(mode === "HARD" ? messages.hard : messages.unlimited);
}

/** Enforcement of one limit: its modes, or on and off for a gate. */
export function TermModeSelect({
  limit,
  term,
  onChange,
  unset,
}: {
  limit: EditableLimit;
  term?: TermDraft | null;
  /** `undefined` when the choice is `unset`. */
  onChange: (term?: TermDraft) => void;
  /** Label of the choice without a term of its own; omitted when a term is required. */
  unset?: string;
}) {
  const intl = useIntl();
  const modeLabel = useModeLabel();
  const gate = limit.kind === "GATE";
  const selected = !term ? UNSET : gate ? (term.enabled ? "ON" : "OFF") : (term.mode ?? UNSET);
  return (
    <SelectField<string>
      aria-label={intl.formatMessage(messages.mode, { key: limit.key })}
      className="w-full"
      value={selected}
      onChange={(next) => {
        if (next === UNSET) {
          onChange(undefined);
        } else if (gate) {
          onChange({ enabled: next === "ON" });
        } else {
          // A hard term keeps its value or starts empty and must be given one before saving.
          onChange({
            mode: next as OperationsMode,
            value: next === "HARD" ? (term?.value ?? null) : null,
          });
        }
      }}
      options={[
        ...(unset ? [{ value: UNSET, label: unset }] : []),
        ...(gate
          ? [
              { value: "ON", label: intl.formatMessage(messages.on) },
              { value: "OFF", label: intl.formatMessage(messages.off) },
            ]
          : limit.modes.map((mode) => ({ value: mode as string, label: modeLabel(mode) }))),
      ]}
    />
  );
}

/** Value of a hard term within the bounds of its limit. */
export function TermValueInput({
  limit,
  term,
  onChange,
}: {
  limit: EditableLimit;
  term?: TermDraft | null;
  onChange: (term: TermDraft) => void;
}) {
  const intl = useIntl();
  if (limit.kind === "GATE" || term?.mode !== "HARD") {
    return (
      <span className="text-sm text-muted-foreground">{intl.formatMessage(messages.noValue)}</span>
    );
  }
  const problem = termProblem(limit, term);
  return (
    <div className="flex flex-col gap-1">
      <AmountInput
        unit={limit.unit}
        min={limit.min}
        max={Math.min(limit.max ?? Infinity, limit.ceiling ?? Infinity)}
        label={intl.formatMessage(messages.value, { key: limit.key })}
        invalid={!!problem}
        value={term.value ?? null}
        onChange={(value) => onChange({ ...term, value })}
      />
      {problem && (
        <span className="text-xs text-destructive">{intl.formatMessage(messages[problem])}</span>
      )}
    </div>
  );
}
