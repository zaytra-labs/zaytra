"use client";

import { useIntl } from "react-intl";
import type { IFilterOptionMatch } from "../../core/filter-options";
import { FilterType } from "../../core/types";
import { FilterTypeLabel } from "./filter-type-label";
import { filterStyles as styles } from "./styles";
import { Text } from "zaytra/admin";

export interface IFilterPickerProps {
  listId: string;
  getOptionId: (index: number) => string;
  /** Flat list of filters in display order. */
  options: IFilterOptionMatch[];
  activeIndex: number;
  onActivate: (index: number) => void;
  onSelect: (option: IFilterOptionMatch) => void;
}

/** Flat list of filters; each option explains which records remain. */
export function FilterPicker({
  listId,
  getOptionId,
  options,
  activeIndex,
  onActivate,
  onSelect,
}: IFilterPickerProps) {
  const intl = useIntl();
  const describe = ({ schema, label }: IFilterOptionMatch) =>
    schema.description
      ? intl.formatMessage({ id: schema.description })
      : intl.formatMessage(
          {
            id:
              schema.type === FilterType.Relation
                ? "admin.core.filters.filterWidget.defaultRelationDescription"
                : "admin.core.filters.filterWidget.defaultFieldDescription",
          },
          { field: label },
        );

  return (
    <div
      id={listId}
      role="listbox"
      aria-label={intl.formatMessage({ id: "admin.core.filters.filterWidget.filter" })}
      className={styles.list}
    >
      {options.map((option, index) => (
        <div
          key={option.keyPath.join("\u0000")}
          id={getOptionId(index)}
          role="option"
          aria-selected={index === activeIndex}
          data-active={index === activeIndex}
          data-testid={`filter-option-${option.schema.payloadKey || option.schema.key}`}
          className={styles.option}
          onMouseEnter={() => onActivate(index)}
          onClick={() => onSelect(option)}
        >
          <div className="flex items-center gap-2">
            <Text strong truncate className={styles.rowLabel}>
              {option.label}
            </Text>
            <FilterTypeLabel type={option.schema.type} />
          </div>
          <Text tone="secondary" className="text-xs">
            {describe(option)}
          </Text>
        </div>
      ))}
    </div>
  );
}
