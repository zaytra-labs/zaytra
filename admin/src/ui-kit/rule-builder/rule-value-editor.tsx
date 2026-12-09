"use client";

import { DatePicker, Input, InputNumber, Select } from "antd";
import dayjs from "dayjs";
import { useIntl } from "react-intl";
import { isMultipleOperator } from "./rule-tree";
import type { IRuleValueContext } from "./types";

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
        <Select
          mode="multiple"
          value={list as Array<string | number | boolean>}
          options={options}
          disabled={disabled}
          status={status}
          placeholder={placeholder}
          onChange={onChange}
          data-testid={testId}
        />
      );
    }
    return (
      <Select
        mode="tags"
        value={list.map(String)}
        open={false}
        tokenSeparators={[","]}
        disabled={disabled}
        status={status}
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
        <InputNumber
          value={typeof value === "number" ? value : null}
          min={field.min}
          max={field.max}
          disabled={disabled}
          status={status}
          placeholder={placeholder}
          style={{ width: "100%" }}
          onChange={(next) => onChange(typeof next === "number" ? next : null)}
          data-testid={testId}
        />
      );
    case "boolean":
      return (
        <Select
          value={typeof value === "boolean" ? value : undefined}
          options={
            options ?? [
              { value: true, label: intl.formatMessage({ id: "admin.core.ruleBuilder.yes" }) },
              { value: false, label: intl.formatMessage({ id: "admin.core.ruleBuilder.no" }) },
            ]
          }
          disabled={disabled}
          status={status}
          onChange={onChange}
          data-testid={testId}
        />
      );
    case "enum":
      return (
        <Select
          value={(value as string | number | boolean | null | undefined) ?? undefined}
          options={options}
          disabled={disabled}
          status={status}
          placeholder={placeholder}
          onChange={onChange}
          data-testid={testId}
        />
      );
    case "date":
      return (
        <DatePicker
          value={typeof value === "string" && value ? dayjs(value) : null}
          disabled={disabled}
          status={status}
          style={{ width: "100%" }}
          onChange={(next) => onChange(next ? next.toISOString() : null)}
          data-testid={testId}
        />
      );
    default:
      return (
        <Input
          value={typeof value === "string" ? value : ""}
          disabled={disabled}
          status={status}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          data-testid={testId}
        />
      );
  }
}
