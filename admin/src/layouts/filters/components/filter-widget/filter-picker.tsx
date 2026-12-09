"use client";

import { Typography } from "antd";
import { FormattedMessage, useIntl } from "react-intl";
import type { IFilterOptionMatch } from "../../core/filter-options";
import { FilterType } from "../../core/types";
import { FilterTypeLabel } from "./filter-type-label";
import { useStyles } from "./styles";

export interface IFilterPickerProps {
  listId: string;
  getOptionId: (index: number) => string;
  /** Flat list of filters in display order. */
  options: IFilterOptionMatch[];
  activeIndex: number;
  onActivate: (index: number) => void;
  onSelect: (option: IFilterOptionMatch) => void;
}

/** Flat list of filters with a description of the active item. */
export function FilterPicker({
  listId,
  getOptionId,
  options,
  activeIndex,
  onActivate,
  onSelect,
}: IFilterPickerProps) {
  const intl = useIntl();
  const { styles, cx } = useStyles();
  const descriptionId = `${listId}-description`;
  const preview = options[activeIndex] ?? options[0];
  const previewDescription = preview
    ? preview.schema.description
      ? intl.formatMessage({ id: preview.schema.description })
      : intl.formatMessage(
          {
            id:
              preview.schema.type === FilterType.Relation
                ? "admin.core.filters.filterWidget.defaultRelationDescription"
                : "admin.core.filters.filterWidget.defaultFieldDescription",
          },
          { field: preview.label },
        )
    : null;

  return (
    <div className={styles.filterColumns}>
      <div
        id={listId}
        role="listbox"
        aria-label={intl.formatMessage({ id: "admin.core.filters.filterWidget.filter" })}
        className={cx(styles.list, styles.filterList)}
      >
        {options.map((option, index) => (
          <div
            key={option.keyPath.join("\u0000")}
            id={getOptionId(index)}
            role="option"
            aria-selected={index === activeIndex}
            aria-describedby={descriptionId}
            data-active={index === activeIndex}
            data-testid={`filter-option-${option.schema.payloadKey || option.schema.key}`}
            className={styles.row}
            onMouseEnter={() => onActivate(index)}
            onClick={() => onSelect(option)}
          >
            <Typography.Text ellipsis className={styles.rowLabel}>
              {option.label}
            </Typography.Text>
            <FilterTypeLabel type={option.schema.type} />
          </div>
        ))}
      </div>
      <div
        id={descriptionId}
        className={styles.filterDescription}
        data-testid="filter-option-description"
      >
        {preview && (
          <>
            <Typography.Text strong>{preview.label}</Typography.Text>
            <FilterTypeLabel type={preview.schema.type} align="start" />
            <div className={styles.descriptionBody}>
              <Typography.Text strong>
                <FormattedMessage id="admin.core.filters.filterWidget.description" />
              </Typography.Text>
              <Typography.Text className={styles.descriptionText}>
                {previewDescription}
              </Typography.Text>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
