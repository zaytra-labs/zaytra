"use client";

import type { RefObject } from "react";
import { LuFilter } from "react-icons/lu";
import { FormattedMessage } from "react-intl";
import { Button } from "zaytra/admin";
import type { IFilterWidgetHandle } from "./filter-widget";

/** Opens the list of filters of a `FilterWidget` that stands elsewhere on the page. */
export function AddFilterButton({ widget }: { widget: RefObject<IFilterWidgetHandle | null> }) {
  return (
    <Button
      variant="outline"
      type="button"
      data-testid="add-filter-button"
      onClick={() => widget.current?.open()}
    >
      <LuFilter aria-hidden />
      <FormattedMessage id="admin.core.filters.filterWidget.addFilter" />
    </Button>
  );
}
