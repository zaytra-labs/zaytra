"use client";

import { Typography } from "antd";
import { useIntl } from "react-intl";
import type { IFilterOptionMatch } from "../../core/filter-options";
import { FilterTypeLabel } from "./filter-type-label";
import { useStyles } from "./styles";

export type AutocompleteItem =
  | { kind: "search"; text: string; disabled: boolean }
  | { kind: "filter"; match: IFilterOptionMatch };

export interface IFilterAutocompleteProps {
  listId: string;
  getOptionId: (index: number) => string;
  items: AutocompleteItem[];
  activeIndex: number;
  onActivate: (index: number) => void;
  onSelect: (item: AutocompleteItem) => void;
}

/** Filter matches for the entered text; the text search comes first. */
export function FilterAutocomplete({
  listId,
  getOptionId,
  items,
  activeIndex,
  onActivate,
  onSelect,
}: IFilterAutocompleteProps) {
  const intl = useIntl();
  const { styles } = useStyles();

  return (
    <div
      id={listId}
      role="listbox"
      aria-label={intl.formatMessage({ id: "admin.core.filters.filterWidget.filter" })}
      className={styles.list}
      data-testid="filter-autocomplete"
    >
      {items.map((item, index) => {
        const disabled = item.kind === "search" && item.disabled;
        const optionProps = {
          id: getOptionId(index),
          role: "option",
          "aria-selected": index === activeIndex,
          "aria-disabled": disabled || undefined,
          "data-active": index === activeIndex,
          className: styles.row,
          onMouseEnter: disabled ? undefined : () => onActivate(index),
          onClick: disabled ? undefined : () => onSelect(item),
        };

        if (item.kind === "search") {
          return (
            <div key="raw-search" {...optionProps} data-testid="filter-raw-search">
              <Typography.Text ellipsis className={styles.rowLabel}>
                {`"${item.text}"`}
              </Typography.Text>
              <Typography.Text type="secondary" className={styles.rowType}>
                {intl.formatMessage({ id: "admin.core.filters.filterWidget.rawSearch" })}
              </Typography.Text>
            </div>
          );
        }

        const { match } = item;
        return (
          <div
            key={match.keyPath.join("\u0000")}
            {...optionProps}
            data-testid={`filter-autocomplete-option-${match.schema.payloadKey || match.schema.key}`}
          >
            <Typography.Text ellipsis className={styles.rowLabel}>
              {match.label}
            </Typography.Text>
            <FilterTypeLabel type={match.schema.type} />
          </div>
        );
      })}
    </div>
  );
}
