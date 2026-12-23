import { useMemo, type CSSProperties, type ReactNode } from "react";
import { LuChevronLeft as LeftOutlined, LuChevronRight as RightOutlined } from "react-icons/lu";
import { FormattedMessage, useIntl } from "react-intl";
import {
  cn,
  Button,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  Text,
  SelectField,
} from "zaytra/admin";

const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

export interface CursorPaginationProps {
  style?: CSSProperties;
  name?: string;
  total: number;
  rangeStart: number;
  rangeEnd: number;
  pageSize: number;
  pageSizeOptions?: number[];
  showPageSizeSelector?: boolean;
  totalLabel?: ReactNode;
  hasNext: boolean;
  hasPrev: boolean;
  onNext: () => void;
  onPrev: () => void;
  onPageSizeChange?: (size: number) => void;
  /** Disable all pagination controls */
  disabled?: boolean;
  /** Tooltip to show when pagination is disabled */
  disabledReason?: string;
}

export function CursorPagination({
  style,
  name,
  total,
  rangeStart,
  rangeEnd,
  pageSize,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  showPageSizeSelector = true,
  totalLabel,
  hasNext,
  hasPrev,
  onNext,
  onPrev,
  onPageSizeChange,
  disabled = false,
  disabledReason,
}: CursorPaginationProps) {
  const intl = useIntl();
  const disabledHint =
    disabledReason ?? intl.formatMessage({ id: "admin.core.cursorPagination.disabledReason" });
  const selectOptions = useMemo(
    () => pageSizeOptions.map((size) => ({ value: size, label: String(size) })),
    [pageSizeOptions],
  );

  const prevButton = (
    <Button
      variant="ghost"
      size="sm"
      type="button"
      data-testid={name ? `${name}-pagination-prev-button` : undefined}
      disabled={!hasPrev || disabled}
      onClick={onPrev}
    >
      <LeftOutlined />
      <FormattedMessage id="admin.core.cursorPagination.previous" />
    </Button>
  );

  const nextButton = (
    <Button
      variant="ghost"
      size="sm"
      type="button"
      data-testid={name ? `${name}-pagination-next-button` : undefined}
      disabled={!hasNext || disabled}
      onClick={onNext}
    >
      <FormattedMessage id="admin.core.cursorPagination.next" />
      <RightOutlined />
    </Button>
  );

  const navButtons = disabled ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="flex gap-2">
          {prevButton}
          {nextButton}
        </div>
      </TooltipTrigger>
      <TooltipContent>{disabledHint}</TooltipContent>
    </Tooltip>
  ) : (
    <div className="flex gap-2">
      {prevButton}
      {nextButton}
    </div>
  );

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-2 py-3",
        showPageSizeSelector ? "justify-end" : "justify-between",
      )}
      style={style}
    >
      {showPageSizeSelector ? (
        <div className="flex gap-2 items-center">
          <Text className="font-medium">
            <FormattedMessage id="admin.core.cursorPagination.rowsPerPage" />
          </Text>
          {disabled ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <SelectField
                  size="sm"
                  data-testid={name ? `${name}-pagination-page-size-select` : undefined}
                  value={pageSize}
                  onChange={(size) => {
                    if (size !== undefined) {
                      onPageSizeChange?.(size);
                    }
                  }}
                  options={selectOptions}
                  style={{ width: 80 }}
                  disabled
                />
              </TooltipTrigger>
              <TooltipContent>{disabledHint}</TooltipContent>
            </Tooltip>
          ) : (
            <SelectField
              size="sm"
              data-testid={name ? `${name}-pagination-page-size-select` : undefined}
              value={pageSize}
              onChange={(size) => {
                if (size !== undefined) {
                  onPageSizeChange?.(size);
                }
              }}
              options={selectOptions}
              style={{ width: 80 }}
            />
          )}
        </div>
      ) : (
        <Text tone="secondary">{totalLabel ?? `${total} rows`}</Text>
      )}

      <div className="flex gap-4 items-center">
        <Text tone="secondary" data-testid={name ? `${name}-pagination-range` : undefined}>
          {rangeStart}–{rangeEnd} <FormattedMessage id="admin.core.cursorPagination.of" /> {total}
        </Text>
        {navButtons}
      </div>
    </div>
  );
}
