"use client";

import { useId, useState } from "react";
import { useIntl } from "react-intl";
import { NumberInput, SelectField } from "zaytra/admin";
import type { OperationsUnit } from "@/graphql/ops-types";
import { BYTE_UNITS, byteFactor } from "../format";

const messages = {
  unit: { id: "admin.ops.amount.unit", defaultMessage: "Unit for {label}" },
};

/**
 * A limit value in its base unit (a count or bytes). Bytes are typed in a chosen unit and sent as
 * whole bytes; the bounds are shown in that unit.
 */
export function AmountInput({
  value,
  onChange,
  unit,
  min,
  max,
  label,
  invalid,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  unit?: OperationsUnit | null;
  min?: number | null;
  max?: number | null;
  /** Accessible name of the value. */
  label: string;
  invalid?: boolean;
}) {
  const intl = useIntl();
  const id = useId();
  const bytes = unit === "bytes";
  const [factor, setFactor] = useState(() => (bytes ? byteFactor(value) : 1));
  const scaled = (bound: number | null | undefined) =>
    bound === null || bound === undefined || !Number.isFinite(bound) ? undefined : bound / factor;
  return (
    <div className="flex items-center gap-2">
      <NumberInput
        className="min-w-20 flex-1"
        aria-label={label}
        aria-invalid={invalid || undefined}
        min={scaled(min) ?? 0}
        max={scaled(max)}
        precision={factor === 1 ? 0 : 6}
        value={value === null ? null : value / factor}
        onChange={(amount) => onChange(amount === null ? null : Math.round(amount * factor))}
      />
      {bytes && (
        <>
          <label className="sr-only" htmlFor={id}>
            {intl.formatMessage(messages.unit, { label })}
          </label>
          <SelectField<number>
            id={id}
            className="w-20"
            value={factor}
            onChange={(next) => {
              setFactor(next);
              // The typed number stays; it now counts in the new unit.
              if (value !== null) {
                onChange(Math.round((value / factor) * next));
              }
            }}
            options={BYTE_UNITS.map((item) => ({ value: item.factor, label: item.label }))}
          />
        </>
      )}
    </div>
  );
}
