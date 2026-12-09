"use client";

import { useCallback, useId, useMemo, useState } from "react";
import type { MouseEvent } from "react";
import { Input, Popover, theme } from "antd";
import { useIntl } from "react-intl";
import { filterOptionMatches, type IFilterOptionMatch } from "../../core/filter-options";
import { getNextActiveIndex } from "../../core/filter-bar-state";
import { FilterAutocomplete, type AutocompleteItem } from "./filter-autocomplete";
import { FilterFieldStop } from "./filter-field-stop";
import { useScrollActiveOption } from "./use-scroll-active-option";
import { isFilterArrowKey } from "./filter-navigation";
import { moveCaretToEnd } from "./move-caret-to-end";
import { fieldRootStyle, useStyles } from "./styles";

export interface IFilterKeyControlProps {
  /** Path of the selected filter, for example `owner.email`. */
  label: string;
  keyPath: string[];
  /** Flat list of filters available as a replacement. */
  options: IFilterOptionMatch[];
  /** A fixed filter cannot be replaced. */
  readOnly?: boolean;
  onSelect: (option: IFilterOptionMatch) => void;
}

/** The list does not take focus from the field: items are selected with virtual focus. */
const keepInputFocus = (event: MouseEvent) => event.preventDefault();

const samePath = (a: string[], b: string[]) =>
  a.length === b.length && a.every((key, index) => key === b[index]);

/**
 * Token filter field. Focus opens autocomplete for the displayed path of the current filter;
 * after typing, matches for the new text are used, and an empty field shows all filters.
 */
export function FilterKeyControl({
  label,
  keyPath,
  options,
  readOnly,
  onSelect,
}: IFilterKeyControlProps) {
  const intl = useIntl();
  const { styles } = useStyles();
  const { token } = theme.useToken();
  const baseId = useId();
  const listId = `${baseId}-list`;
  const getOptionId = useCallback((index: number) => `${baseId}-option-${index}`, [baseId]);
  const [open, setOpen] = useState(false);
  /** Entered text; `null` means the field shows the current filter. */
  const [draft, setDraft] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);

  const query = draft ?? label;
  const matches = useMemo(
    () => (query.trim() === "" ? options : filterOptionMatches(options, query, intl.locale)),
    [intl.locale, options, query],
  );
  const items = useMemo<AutocompleteItem[]>(
    () => matches.map((match) => ({ kind: "filter", match })),
    [matches],
  );
  const listOpen = open && items.length > 0;

  const scrollToActive = useScrollActiveOption(getOptionId, activeIndex, listOpen);

  const reset = () => {
    setOpen(false);
    setDraft(null);
    setActiveIndex(-1);
  };

  const select = (option: IFilterOptionMatch | undefined) => {
    reset();
    if (option && !samePath(option.keyPath, keyPath)) {
      onSelect(option);
    }
  };

  return (
    <FilterFieldStop>
      <Popover
        trigger={[]}
        placement="bottomLeft"
        arrow={false}
        open={listOpen}
        classNames={{ root: styles.autocomplete }}
        styles={{ container: { padding: token.paddingXS } }}
        content={
          <div onMouseDown={keepInputFocus}>
            <FilterAutocomplete
              listId={listId}
              getOptionId={getOptionId}
              items={items}
              activeIndex={activeIndex}
              onActivate={setActiveIndex}
              onSelect={(item) => item.kind === "filter" && select(item.match)}
            />
          </div>
        }
      >
        <Input
          role="combobox"
          aria-expanded={listOpen}
          aria-controls={listOpen ? listId : undefined}
          aria-activedescendant={
            listOpen && activeIndex >= 0 ? getOptionId(activeIndex) : undefined
          }
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-label={intl.formatMessage({ id: "admin.core.filters.filterWidget.filter" })}
          size="small"
          variant="borderless"
          readOnly={readOnly}
          classNames={{ root: `${styles.field} ${styles.keyField}`, input: styles.autoWidthInput }}
          styles={{ root: fieldRootStyle }}
          data-testid="filter-key-input"
          tabIndex={-1}
          value={draft ?? label}
          onFocus={(event) => {
            if (readOnly) {
              return;
            }
            moveCaretToEnd(event.currentTarget);
            setOpen(true);
            setActiveIndex(matches.findIndex((option) => samePath(option.keyPath, keyPath)));
          }}
          onMouseDown={(event) => {
            if (readOnly) {
              return;
            }
            // Do not let the browser put the caret at the click point; the click only activates the field.
            event.preventDefault();
            event.currentTarget.focus();
            moveCaretToEnd(event.currentTarget);
          }}
          onClick={(event) => {
            if (!readOnly) {
              moveCaretToEnd(event.currentTarget);
            }
          }}
          onBlur={reset}
          onChange={({ target }) => {
            setOpen(true);
            setDraft(target.value);
            setActiveIndex(-1);
          }}
          onKeyDown={(event) => {
            // Arrows at the text edge and Escape with a closed list are handled by the filter bar.
            if (!isFilterArrowKey(event.key) && !(event.key === "Escape" && !open)) {
              event.stopPropagation();
            }
            if (readOnly || event.nativeEvent.isComposing) {
              return;
            }
            switch (event.key) {
              case "ArrowDown":
              case "ArrowUp": {
                event.preventDefault();
                const delta = event.key === "ArrowDown" ? 1 : -1;
                setOpen(true);
                scrollToActive();
                setActiveIndex(
                  getNextActiveIndex(
                    activeIndex,
                    delta,
                    items.map(() => true),
                  ),
                );
                return;
              }
              case "Enter":
                if (listOpen) {
                  event.preventDefault();
                  select(matches[activeIndex >= 0 ? activeIndex : 0]);
                }
                return;
              case "Escape":
                if (open) {
                  event.preventDefault();
                  reset();
                }
            }
          }}
        />
      </Popover>
    </FilterFieldStop>
  );
}
