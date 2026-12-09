"use client";

import { useMemo, useState } from "react";
import dayjs from "dayjs";
import { DatePicker, Flex, theme } from "antd";
import { LuArrowRight } from "react-icons/lu";
import { useIntl } from "react-intl";
import type { FilterScalar } from "../../core/types";
import { isRelativeDatePreset, relativeDatePresets } from "../../core/relative-date-presets";
import { FilterOptionsDropdown } from "./filter-options-dropdown";
import { FilterFieldStop } from "./filter-field-stop";
import { EMPTY_VALUE_PLACEHOLDER, fieldRootStyle, useStyles } from "./styles";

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
  const { styles } = useStyles();
  const { token } = theme.useToken();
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
        <DatePicker
          data-filter-editable-value=""
          tabIndex={-1}
          data-testid="filter-absolute-date"
          size="small"
          suffixIcon={null}
          allowClear={false}
          format={pattern}
          variant="borderless"
          classNames={{ root: styles.valueField }}
          // The nested input stretches to the full field width by default; the width follows the content.
          // Same height as the other value fields: the picker's padding increases it to the token height.
          styles={{
            root: { ...fieldRootStyle, height: token.controlHeightSM, paddingBlock: 0 },
            input: {
              color: token.colorPrimary,
              fieldSizing: "content",
              width: "auto",
              minWidth: 16,
              textAlign: "center",
            },
          }}
          autoFocus={autoFocus || absoluteRequested}
          open={calendarOpen}
          onOpenChange={setCalendarOpen}
          onKeyDown={(event) => {
            // Escape closes the calendar instead of selecting the token.
            if (event.key === "Escape" && calendarOpen) {
              event.stopPropagation();
            }
          }}
          placeholder={EMPTY_VALUE_PLACEHOLDER}
          value={absoluteDate?.isValid() ? absoluteDate : null}
          onChange={(date) => {
            onChange(date ? [date.format(FILTER_DATE_FORMAT)] : []);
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
              <Flex gap="small" align="center">
                {intl.formatMessage({ id: "admin.core.filters.datePresets.absoluteDate" })}
                <LuArrowRight aria-hidden="true" />
              </Flex>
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
