/**
 * @e2eScope Audit log
 * @e2e UI-afil — Search the activity by a field and clear the search
 * @e2e UI-alfl — Filter the activity by the action, the date and several fields
 */
"use client";
import { useId, useState } from "react";
import { LuSearch } from "react-icons/lu";
import { useIntl } from "react-intl";
import type { ApiAuditEntryWhereInput } from "@/graphql/types";
import { Button, Input, Label, SelectField } from "zaytra/admin";

const fields = [
  "actorId",
  "aggregateType",
  "targetId",
  "sourceService",
  "commands",
  "eventType",
  "correlationId",
] as const;
type Field = (typeof fields)[number];
export function HistoryFilters({
  onChange,
}: {
  onChange: (value: ApiAuditEntryWhereInput) => void;
}) {
  const intl = useIntl();
  const fieldId = useId();
  const [field, setField] = useState<Field>("commands");
  const [values, setValues] = useState<Partial<Record<Field, string>>>({});
  const [draft, setDraft] = useState("");
  const selectField = (next: Field) => {
    setField(next);
    setDraft(values[next] ?? "");
  };
  const search = (text: string) => {
    const next = { ...values, [field]: text.trim() };
    setValues(next);
    setDraft(text.trim());
    onChange(
      Object.fromEntries(
        Object.entries(next)
          .filter(([, v]) => v.trim())
          .map(([k, v]) => [k, k === "commands" ? [v.trim()] : v.trim()]),
      ),
    );
  };
  const label = (key: Field) => intl.formatMessage({ id: "admin.system.audit." + key });
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="grid gap-2">
        <Label htmlFor={fieldId}>{intl.formatMessage({ id: "admin.system.audit.searchBy" })}</Label>
        <SelectField
          id={fieldId}
          value={field}
          onChange={selectField}
          options={fields.map((value) => ({ value, label: label(value) }))}
          style={{ width: 160 }}
        />
      </div>
      <div className="relative w-[270px]">
        <Input
          type="search"
          className="pr-9"
          placeholder={label(field)}
          aria-label={label(field)}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              search(draft);
            }
          }}
        />
        <button
          type="button"
          className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-muted-foreground hover:text-foreground"
          aria-label={label(field)}
          onClick={() => search(draft)}
        >
          <LuSearch className="size-4" />
        </button>
      </div>
      <Button
        variant="outline"
        type="button"
        disabled={!draft && !Object.values(values).some(Boolean)}
        onClick={() => {
          setDraft("");
          setValues({});
          onChange({});
        }}
      >
        {intl.formatMessage({ id: "admin.system.audit.reset" })}
      </Button>
      {Object.entries(values)
        .filter(([k, v]) => v && k !== field)
        .map(([k, v]) => (
          <Button variant="outline" type="button" key={k} onClick={() => selectField(k as Field)}>
            {label(k as Field)} · {v}
          </Button>
        ))}
    </div>
  );
}
