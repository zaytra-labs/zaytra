"use client";

import { useIntl } from "react-intl";
import { isMultipleOperator } from "./rule-tree";
import type { IRuleValueContext } from "./types";
import { DatePicker, SelectField, NumberInput, Input } from "zaytra/admin";

/** Value editor by field `type`; for complex types the domain passes `renderValue`. */
export function RuleValueEditor({
  field,
  operatorDefinition,
  value,
  onChange,
  disabled,
  invalid,
  testId,
}: IRuleValueContext) {
  const intl = useIntl();
  const status = invalid ? "error" : undefined;
  const multiple = isMultipleOperator(operatorDefinition);
  const options = field.options?.map((option) => ({ value: option.value, label: option.label }));
  const placeholder =
    field.placeholder ??
    intl.formatMessage({
      id: multiple
        ? "admin.core.ruleBuilder.valuesPlaceholder"
        : "admin.core.ruleBuilder.valuePlaceholder",
    });

  if (multiple) {
    const list = Array.isArray(value) ? value : [];
    if (field.type === "enum" && options) {
      return (
        <SelectField
          multiple
          invalid={status === "error"}
          value={list as Array<string | number | boolean>}
          options={options}
          disabled={disabled}
          placeholder={placeholder}
          onChange={onChange}
          data-testid={testId}
        />
      );
    }
    return (
      <SelectField
        multiple
        creatable
        invalid={status === "error"}
        value={list.map(String)}
        options={[]}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(values: string[]) => {
          const items = values.map((item) => item.trim()).filter(Boolean);
          onChange(field.type === "number" ? items.map(Number).filter(Number.isFinite) : items);
        }}
        data-testid={testId}
      />
    );
  }

  switch (field.type) {
    case "number":
      return (
        <NumberInput
          aria-invalid={status === "error" || undefined}
          value={typeof value === "number" ? value : null}
          min={field.min}
          max={field.max}
          disabled={disabled}
          placeholder={placeholder}
          style={{ width: "100%" }}
          onChange={(next) => onChange(typeof next === "number" ? next : null)}
          data-testid={testId}
        />
      );
    case "boolean":
      return (
        <SelectField
          invalid={status === "error"}
          value={typeof value === "boolean" ? value : undefined}
          options={
            options ?? [
              { value: true, label: intl.formatMessage({ id: "admin.core.ruleBuilder.yes" }) },
              { value: false, label: intl.formatMessage({ id: "admin.core.ruleBuilder.no" }) },
            ]
          }
          disabled={disabled}
          onChange={onChange}
          data-testid={testId}
        />
      );
    case "enum":
      return (
        <SelectField
          invalid={status === "error"}
          value={(value as string | number | boolean | null | undefined) ?? undefined}
          options={options ?? []}
          disabled={disabled}
          placeholder={placeholder}
          onChange={onChange}
          data-testid={testId}
        />
      );
    case "date":
      return (
        <DatePicker
          value={typeof value === "string" && value ? new Date(value) : null}
          disabled={disabled}
          invalid={status === "error"}
          onChange={(next) => onChange(next ? next.toISOString() : null)}
          data-testid={testId}
        />
      );
    default:
      return (
        <Input
          aria-invalid={status === "error" || undefined}
          value={typeof value === "string" ? value : ""}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          data-testid={testId}
        />
      );
  }
}
