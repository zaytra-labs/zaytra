"use client";

import { useIntl } from "react-intl";
import { DatePicker } from "zaytra/admin";
import { TermModeSelect, TermValueInput } from "../../shared/components/term-fields";
import type { EditableLimit, TermDraft } from "../../shared/terms";
import { utcDay, utcInstant } from "../../shared/utc";

/** An organization override; `null` means the profile value applies. */
export type OverrideDraft = TermDraft & { expiresAt?: string | null };

const messages = {
  followProfile: { id: "admin.ops.limits.followProfile", defaultMessage: "Follow profile" },
  expires: { id: "admin.ops.limits.expires", defaultMessage: "No end date" },
  expiresFor: { id: "admin.ops.limits.expiresFor", defaultMessage: "Last day for {key}, UTC" },
};

/** Inline editor of one override: its value, or the profile value, and the day it ends. */
export function OverrideEditor({
  limit,
  override,
  onChange,
}: {
  limit: EditableLimit;
  override: OverrideDraft | null;
  onChange: (override: OverrideDraft | null) => void;
}) {
  const intl = useIntl();
  // Editing the value keeps the end of a temporary override as it is stored.
  const change = (term?: TermDraft) =>
    onChange(term ? { ...term, expiresAt: override?.expiresAt } : null);
  return (
    <div className="flex flex-col gap-2">
      <TermModeSelect
        limit={limit}
        term={override}
        unset={intl.formatMessage(messages.followProfile)}
        onChange={change}
      />
      {override?.mode === "HARD" && (
        <TermValueInput limit={limit} term={override} onChange={change} />
      )}
      {override && (
        <DatePicker
          allowClear
          aria-label={intl.formatMessage(messages.expiresFor, { key: limit.key })}
          placeholder={intl.formatMessage(messages.expires)}
          value={utcDay(override.expiresAt)}
          onChange={(day) =>
            onChange({ ...override, expiresAt: day ? utcInstant(day, "23:59:59") : null })
          }
        />
      )}
    </div>
  );
}
