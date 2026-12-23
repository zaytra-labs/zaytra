"use client";

import { useEffect, useMemo, useState } from "react";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";
import { LuArrowRight } from "react-icons/lu";
import { useIntl } from "react-intl";
import { Calendar, Input, Popover, PopoverAnchor, PopoverContent, cn } from "zaytra/admin";
import { getDatePickerLocale } from "@/localization/date-locale";
import type { FilterScalar } from "../../core/types";
import { isRelativeDatePreset, relativeDatePresets } from "../../core/relative-date-presets";
import { FilterOptionsDropdown } from "./filter-options-dropdown";
import { FilterFieldStop } from "./filter-field-stop";
import { EMPTY_VALUE_PLACEHOLDER, fieldInputClass, filterStyles as styles } from "./styles";

dayjs.extend(customParseFormat);

/** Calendar date format in the filter state and the URL. */
export const FILTER_DATE_FORMAT = "YYYY-MM-DD";

const ABSOLUTE_OPTION = "absolute";

/** dayjs template for displaying a date in the locale's field order, for example `DD.MM.YYYY`. */
export function getLocaleDatePattern(locale: string): string {
  const tokens: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {
    day: "DD",
    month: "MM",
    year: "YYYY",
  };
  return new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric" })
    .formatToParts(new Date(2000, 10, 22))
    .map((part) => tokens[part.type] ?? part.value)
    .join("");
}

export function DateFilterValueControl({
  value,
  onChange,
  autoFocus,
  onSubmit,
}: {
  value: FilterScalar[];
  onChange: (value: FilterScalar[]) => void;
  autoFocus?: boolean;
  /** A date or period was selected: focus moves to the filter search field. */
  onSubmit?: () => void;
}) {
  const intl = useIntl();
  const selected = value[0];
  const preset = isRelativeDatePreset(selected) ? selected : undefined;
  const absoluteDate = typeof selected === "string" && !preset ? dayjs(selected) : null;
  // An empty value shows presets until the user explicitly chooses an exact date.
  const [absoluteRequested, setAbsoluteRequested] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const pattern = useMemo(() => getLocaleDatePattern(intl.locale), [intl.locale]);

  if (absoluteDate?.isValid() || (absoluteRequested && !preset)) {
    return (
      <FilterFieldStop>
        <AbsoluteDateInput
          pattern={pattern}
          locale={intl.locale}
          value={absoluteDate?.isValid() ? absoluteDate.toDate() : null}
          autoFocus={autoFocus || absoluteRequested}
          open={calendarOpen}
          onOpenChange={setCalendarOpen}
          onChange={(date) => {
            onChange(date ? [dayjs(date).format(FILTER_DATE_FORMAT)] : []);
            if (date) {
              onSubmit?.();
            }
          }}
        />
      </FilterFieldStop>
    );
  }

  return (
    <span data-testid="filter-relative-date">
      <FilterOptionsDropdown
        options={Object.entries(relativeDatePresets).map(([key, item]) => {
          const label = intl.formatMessage({ id: item.label });
          return { key, label, tagLabel: label };
        })}
        value={preset ? [preset] : []}
        isMultiple={false}
        autoFocus={autoFocus}
        aria-label={intl.formatMessage({
          id: "admin.core.filters.filterWidget.filterValueControl.select",
        })}
        extraItems={[
          {
            key: ABSOLUTE_OPTION,
            label: (
              <div className="flex gap-2 items-center">
                {intl.formatMessage({ id: "admin.core.filters.datePresets.absoluteDate" })}
                <LuArrowRight aria-hidden="true" />
              </div>
            ),
            onClick: () => {
              setAbsoluteRequested(true);
              setCalendarOpen(true);
              onChange([]);
            },
          },
        ]}
        onChange={([next]) => {
          if (isRelativeDatePreset(next)) {
            setAbsoluteRequested(false);
            onChange([next]);
          }
        }}
        onSubmit={onSubmit}
      />
    </span>
  );
}

/**
 * Exact date of the filter: typed in the locale's field order or picked in the calendar that opens
 * below the field. The width follows the text, like the other value fields.
 */
function AbsoluteDateInput({
  pattern,
  locale,
  value,
  autoFocus,
  open,
  onOpenChange,
  onChange,
}: {
  pattern: string;
  locale: string;
  value: Date | null;
  autoFocus?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (date: Date | null) => void;
}) {
  const formatted = value ? dayjs(value).format(pattern) : "";
  const [text, setText] = useState(formatted);
  useEffect(() => setText(formatted), [formatted]);

  const commit = () => {
    if (text.trim() === "") {
      if (value) {
        onChange(null);
      }
      return;
    }
    const parsed = dayjs(text, pattern, true);
    if (parsed.isValid()) {
      if (!value || !parsed.isSame(value, "day")) {
        onChange(parsed.toDate());
      }
    } else {
      setText(formatted);
    }
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverAnchor asChild>
        <Input
          data-filter-editable-value=""
          data-testid="filter-absolute-date"
          tabIndex={-1}
          className={cn(
            fieldInputClass,
            styles.valueField,
            styles.autoWidthInput,
            "h-6 text-center",
          )}
          autoFocus={autoFocus}
          placeholder={EMPTY_VALUE_PLACEHOLDER}
          value={text}
          onChange={({ target }) => setText(target.value)}
          onFocus={() => onOpenChange(true)}
          onClick={() => onOpenChange(true)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
              onOpenChange(false);
            }
            // Escape closes the calendar instead of selecting the token.
            if (event.key === "Escape" && open) {
              event.stopPropagation();
              onOpenChange(false);
            }
          }}
        />
      </PopoverAnchor>
      <PopoverContent
        align="start"
        className="w-auto p-0"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onMouseDown={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          if ((event.target as HTMLElement | null)?.closest("[data-filter-editable-value]")) {
            event.preventDefault();
          }
        }}
      >
        <Calendar
          mode="single"
          locale={getDatePickerLocale(locale)}
          selected={value ?? undefined}
          defaultMonth={value ?? undefined}
          onSelect={(date) => {
            onOpenChange(false);
            onChange(date ?? null);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
