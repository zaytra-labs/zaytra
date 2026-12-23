"use client";

import { useState } from "react";
import type { RefObject } from "react";
import { useIntl } from "react-intl";
import { FilterFieldStop } from "./filter-field-stop";
import { isFilterArrowKey } from "./filter-navigation";
import { editQuotedRawSearch } from "./raw-search-input";
import { fieldInputClass, filterStyles as styles } from "./styles";
import { Input, cn } from "zaytra/admin";

export interface ISearchTokenProps {
  inputRef: RefObject<HTMLInputElement | null>;
  /** Search text without quotes. */
  text: string;
  onEdit: (text: string) => void;
  /** Applies the edited text. */
  onCommit: () => void;
  onFocus: () => void;
  /** Enter: move to the filter input field. */
  onSubmit: () => void;
}

/** Text search token: editable text in quotes. */
export function SearchToken({
  inputRef,
  text,
  onEdit,
  onCommit,
  onFocus,
  onSubmit,
}: ISearchTokenProps) {
  {
    const intl = useIntl();
    const [editingValue, setEditingValue] = useState<string | null>(null);

    return (
      <FilterFieldStop>
        <Input
          className={cn(fieldInputClass, styles.field, styles.rawSearchInput)}
          ref={inputRef}
          tabIndex={-1}
          value={editingValue ?? `"${text}"`}
          aria-label={intl.formatMessage({ id: "admin.core.filters.filterWidget.rawSearch" })}
          data-testid="filter-raw-search-input"
          onFocus={onFocus}
          onChange={({ target }) => {
            setEditingValue(target.value);
            const edit = editQuotedRawSearch(
              text,
              target.value,
              target.selectionStart ?? target.value.length,
              target.selectionEnd ?? target.value.length,
            );
            onEdit(edit.value);
          }}
          onBlur={() => {
            setEditingValue(null);
            onCommit();
          }}
          onKeyDown={(event) => {
            // Arrows at the text edge move to the adjacent parts of the filter bar.
            if (!isFilterArrowKey(event.key)) {
              event.stopPropagation();
            }
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onSubmit();
            }
          }}
        />
      </FilterFieldStop>
    );
  }
}
