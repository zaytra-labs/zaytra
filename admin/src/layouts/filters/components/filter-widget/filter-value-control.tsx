"use client";

import { Input, InputNumber, theme } from "antd";
import { useRef, type FocusEvent, type FormEvent, type ReactNode } from "react";
import { useIntl } from "react-intl";
import { FilterType } from "../../core/types";
import type { FilterScalar, IFilterOption, IResolvedFilter } from "../../core/types";
import { isMultipleValueOperator } from "../../core/operators";
import { getFilterOptions } from "../../core/filter-value";
import { RelationControl } from "../relation-control";
import { DateFilterValueControl } from "./date-filter-value-control";
import { FilterOptionsDropdown } from "./filter-options-dropdown";
import { FilterFieldStop } from "./filter-field-stop";
import { EMPTY_VALUE_PLACEHOLDER, fieldRootStyle, useStyles } from "./styles";

export interface IFilterValueControlProps {
  filter: IResolvedFilter;
  onChange: (value: FilterScalar[]) => void;
  /** Focus on mount; only for a just-added filter. */
  autoFocus?: boolean;
  /** The value was applied (Enter, option chosen): focus moves to the filter search field. */
  onSubmit?: () => void;
}

// The menu distinguishes options by a string key, so null and boolean are encoded as strings.
const keyOf = (item: FilterScalar) => JSON.stringify(item);

const NUMERIC_TYPES = new Set([FilterType.Number, FilterType.Integer]);

const labelText = (label: ReactNode) => (typeof label === "string" ? label : String(label ?? ""));

/** InputNumber keeps invalid characters in its draft even when onChange rejects the value. */
function useNumericFilterInput(integer: boolean) {
  const lastValid = useRef("");
  return {
    onFocusCapture: (event: FocusEvent<HTMLElement>) => {
      if (event.target instanceof HTMLInputElement) {
        lastValid.current = event.target.value;
      }
    },
    onInputCapture: (event: FormEvent<HTMLElement>) => {
      if (!(event.target instanceof HTMLInputElement)) {
        return;
      }
      const input = event.target;
      if ((integer ? /^-?\d*$/ : /^-?\d*(?:\.\d*)?$/).test(input.value)) {
        lastValid.current = input.value;
      } else {
        input.value = lastValid.current;
      }
    },
  };
}

function StringFilterInput({
  value,
  autoFocus,
  onChange,
  onSubmit,
}: {
  value: string;
  autoFocus?: boolean;
  onChange: (value: string) => void;
  onSubmit?: () => void;
}) {
  const { styles } = useStyles();
  const { token } = theme.useToken();
  // Spaces are kept while typing; the value is trimmed when applied.
  const applyTrimmed = () => {
    if (value !== value.trim()) {
      onChange(value.trim());
    }
  };

  return (
    <FilterFieldStop>
      <Input
        data-filter-editable-value=""
        tabIndex={-1}
        size="small"
        autoFocus={autoFocus}
        variant="borderless"
        placeholder={EMPTY_VALUE_PLACEHOLDER}
        classNames={{ root: styles.valueField, input: styles.autoWidthInput }}
        styles={{ root: fieldRootStyle, input: { color: token.colorPrimary, textAlign: "center" } }}
        value={value}
        onChange={({ target }) => onChange(target.value)}
        onBlur={applyTrimmed}
        onPressEnter={() => {
          applyTrimmed();
          onSubmit?.();
        }}
      />
    </FilterFieldStop>
  );
}

/** Values are chosen from a menu and shown as tags joined by `or`, as for relations. */
function OptionsControl({
  options,
  value,
  isMultiple,
  autoFocus,
  onChange,
  onSubmit,
}: {
  options: IFilterOption[];
  value: FilterScalar[];
  isMultiple: boolean;
  autoFocus?: boolean;
  onChange: (value: FilterScalar[]) => void;
  onSubmit?: () => void;
}) {
  const intl = useIntl();
  const byKey = new Map(options.map((option) => [keyOf(option.value), option]));
  const items = options.map((option) => {
    const label =
      option.label in intl.messages ? intl.formatMessage({ id: option.label }) : option.label;
    return { key: keyOf(option.value), label, tagLabel: labelText(label) };
  });

  return (
    <FilterOptionsDropdown
      options={items}
      value={value.map(keyOf)}
      isMultiple={isMultiple}
      autoFocus={autoFocus}
      aria-label={intl.formatMessage({
        id: "admin.core.filters.filterWidget.filterValueControl.select",
      })}
      onChange={(keys) =>
        onChange(keys.flatMap((key) => (byKey.has(key) ? [byKey.get(key)!.value] : [])))
      }
      onSubmit={onSubmit}
    />
  );
}

export const FilterValueControl = ({
  filter,
  onChange,
  autoFocus,
  onSubmit,
}: IFilterValueControlProps) => {
  const { schema, operator, value } = filter;
  const { styles } = useStyles();
  const { token } = theme.useToken();
  const numericInputValidation = useNumericFilterInput(schema.type === FilterType.Integer);
  // InputNumber has a fixed root width and `width: 100%` on the nested input, so
  // the width is set directly in both slots.
  const numberSlots = {
    "data-filter-editable-value": "",
    tabIndex: -1,
    size: "small",
    controls: false,
    variant: "borderless",
    placeholder: EMPTY_VALUE_PLACEHOLDER,
    classNames: { root: styles.valueField },
    styles: {
      root: { ...fieldRootStyle, width: "auto" },
      prefix: { color: token.colorPrimary },
      input: {
        fieldSizing: "content",
        width: "auto",
        minWidth: 16,
        color: token.colorPrimary,
        textAlign: "center",
      },
    },
  } as const;
  const isMultiple = isMultipleValueOperator(operator);
  const first = value[0];

  if (schema.type === FilterType.Date) {
    return (
      <DateFilterValueControl
        value={value}
        onChange={onChange}
        autoFocus={autoFocus}
        onSubmit={onSubmit}
      />
    );
  }

  if (NUMERIC_TYPES.has(schema.type)) {
    return (
      <FilterFieldStop>
        <InputNumber<number>
          {...numberSlots}
          {...numericInputValidation}
          autoFocus={autoFocus}
          precision={schema.type === FilterType.Integer ? 0 : undefined}
          value={typeof first === "number" ? first : null}
          onChange={(next) => onChange(next === null ? [] : [next])}
          onPressEnter={onSubmit}
        />
      </FilterFieldStop>
    );
  }

  if (schema.type === FilterType.Relation && schema.entity) {
    return (
      <RelationControl
        entity={schema.entity}
        value={value.filter((item): item is string => typeof item === "string")}
        onChange={onChange}
        isMultiple={isMultiple}
        autoFocus={autoFocus}
        onSubmit={onSubmit}
      />
    );
  }

  const options = getFilterOptions(schema);
  if (options) {
    return (
      <OptionsControl
        options={options}
        value={value}
        isMultiple={isMultiple}
        autoFocus={autoFocus}
        onChange={onChange}
        onSubmit={onSubmit}
      />
    );
  }

  // While typing, the text is stored as entered; on blur and Enter the edges are trimmed.
  return (
    <StringFilterInput
      autoFocus={autoFocus}
      value={typeof first === "string" ? first : ""}
      onChange={(next) => onChange(next ? [next] : [])}
      onSubmit={onSubmit}
    />
  );
};
