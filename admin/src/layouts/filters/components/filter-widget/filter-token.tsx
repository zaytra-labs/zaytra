"use client";

import { memo, useRef, useState } from "react";
import { Button, ConfigProvider, Dropdown } from "antd";
import { LuCheck as CheckOutlined, LuX as CloseOutlined } from "react-icons/lu";
import { useIntl } from "react-intl";
import type { FilterOperator, FilterScalar, IResolvedFilter } from "../../core/types";
import {
  getOperatorDisplay,
  isValuelessOperator,
  sortOperatorsForDisplay,
} from "../../core/operators";
import { formatFilterPathLabel, type IFilterOptionMatch } from "../../core/filter-options";
import { getValueForOperator } from "../../core/filter-value";
import { FilterKeyControl } from "./filter-key-control";
import { FilterValueControl } from "./filter-value-control";
import { FilterValueField } from "./filter-value-tags";
import { filterStopProps } from "./filter-navigation";
import { moveCaretToEnd } from "./move-caret-to-end";
import { useStyles } from "./styles";

const editableInput = (target: EventTarget): HTMLInputElement | null => {
  if (!(target instanceof Element)) {
    return null;
  }
  const control = target.closest<HTMLElement>("[data-filter-editable-value]");
  const input = control instanceof HTMLInputElement ? control : control?.querySelector("input");
  return input && !input.readOnly && !input.disabled ? input : null;
};

export interface IFilterTokenProps {
  filter: IResolvedFilter;
  autoFocus: boolean;
  /** Flat list of filters for replacing the token's filter. */
  options: IFilterOptionMatch[];
  onChange: (id: string, updates: { operator?: FilterOperator; value?: FilterScalar[] }) => void;
  /** Replaces the filter with another one, keeping the position; operator and value are reset. */
  onReplace: (id: string, option: IFilterOptionMatch) => void;
  onRemove: (id: string) => void;
  /** The value was applied: focus moves to the filter search field. */
  onSubmit: () => void;
  tokenRef: (id: string, element: HTMLDivElement | null) => void;
}

export const FilterToken = memo(function FilterToken({
  filter,
  autoFocus,
  options,
  onChange,
  onReplace,
  onRemove,
  onSubmit,
  tokenRef,
}: IFilterTokenProps) {
  const intl = useIntl();
  const { styles } = useStyles();
  const { schema } = filter;
  const label = formatFilterPathLabel(schema, filter.parents);
  const testId = schema.payloadKey || schema.key;
  const formatOperator = (operator: FilterOperator) => {
    const display = getOperatorDisplay(operator, schema.type, schema);
    return display.literal;
  };
  const isSymbolicOperator = (operator: FilterOperator) => {
    const display = getOperatorDisplay(operator, schema.type, schema);
    return /^[<>=!]+$/.test(display.literal);
  };
  const operators = sortOperatorsForDisplay(schema.operators, schema.type);
  const operatorButtonRef = useRef<HTMLButtonElement>(null);
  const [operatorMenuOpen, setOperatorMenuOpen] = useState(false);
  // A sole operator cannot be changed, so the button does not take part in navigation.
  const operatorButton = (
    <Button
      ref={operatorButtonRef}
      {...(operators.length > 1 ? filterStopProps : {})}
      className={
        isSymbolicOperator(filter.operator)
          ? `${styles.operatorButton} ${styles.symbolicOperator}`
          : styles.operatorButton
      }
      size="small"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === "ArrowDown" && operators.length > 1) {
          event.preventDefault();
          setOperatorMenuOpen(true);
        }
      }}
    >
      {formatOperator(filter.operator)}
    </Button>
  );

  return (
    <div
      ref={(element) => tokenRef(filter.id, element)}
      role="group"
      aria-label={label}
      tabIndex={-1}
      data-filter-token=""
      className={styles.token}
      data-testid={`filter-badge-${testId}`}
      onKeyDown={(event) => {
        const removeKey = event.key === "Backspace" || event.key === "Delete";
        if (event.target === event.currentTarget && removeKey && !schema.fixed) {
          event.preventDefault();
          onRemove(filter.id);
        }
      }}
    >
      <div className={styles.tokenLabel}>
        <FilterKeyControl
          label={label}
          keyPath={filter.keyPath}
          options={options}
          readOnly={schema.fixed}
          onSelect={(option) => onReplace(filter.id, option)}
        />
      </div>
      <div className={styles.tokenOperator}>
        {/* No click wave: it highlights the operator with colorPrimary. */}
        <ConfigProvider wave={{ disabled: true }}>
          {operators.length > 1 ? (
            <Dropdown
              trigger={["click"]}
              open={operatorMenuOpen}
              onOpenChange={setOperatorMenuOpen}
              autoFocus
              menu={{
                className: styles.operatorMenu,
                selectedKeys: [filter.operator],
                items: operators.map((operator) => ({
                  key: operator,
                  icon: (
                    <CheckOutlined
                      style={{ visibility: operator === filter.operator ? "visible" : "hidden" }}
                    />
                  ),
                  label: (
                    <span
                      className={isSymbolicOperator(operator) ? styles.symbolicOperator : undefined}
                    >
                      {formatOperator(operator)}
                    </span>
                  ),
                  onClick: () => {
                    setOperatorMenuOpen(false);
                    onChange(filter.id, { operator, value: getValueForOperator(filter, operator) });
                    // The menu closes together with item focus; focus returns to the operator.
                    requestAnimationFrame(() => operatorButtonRef.current?.focus());
                  },
                })),
              }}
            >
              {operatorButton}
            </Dropdown>
          ) : (
            operatorButton
          )}
        </ConfigProvider>
      </div>
      <div
        className={styles.tokenValue}
        data-testid={`filter-badge-value-${testId}`}
        onFocusCapture={(event) => {
          const input = editableInput(event.target);
          if (input) {
            moveCaretToEnd(input);
          }
        }}
        onMouseDownCapture={(event) => {
          const input = editableInput(event.target);
          if (input) {
            event.preventDefault();
            input.focus();
            moveCaretToEnd(input);
          }
        }}
        onClickCapture={(event) => {
          const input = editableInput(event.target);
          if (input) {
            moveCaretToEnd(input);
          }
        }}
      >
        {!isValuelessOperator(filter.operator) && (
          <FilterValueField>
            <FilterValueControl
              filter={filter}
              autoFocus={autoFocus}
              onChange={(value) => onChange(filter.id, { value })}
              onSubmit={onSubmit}
            />
          </FilterValueField>
        )}
        {!schema.fixed && (
          <Button
            variant="link"
            color="default"
            size="small"
            {...filterStopProps}
            className={styles.removeButton}
            styles={{ root: { minWidth: 0, paddingInline: 0, width: "auto" } }}
            icon={<CloseOutlined />}
            aria-label={intl.formatMessage(
              { id: "admin.core.pickerField.remove" },
              { title: label },
            )}
            data-testid={`filter-badge-remove-${testId}`}
            onClick={() => onRemove(filter.id)}
          />
        )}
      </div>
    </div>
  );
});
