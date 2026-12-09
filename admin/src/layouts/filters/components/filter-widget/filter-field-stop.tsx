"use client";

import type { ReactNode } from "react";
import { FILTER_FIELD_ATTRIBUTE, filterStopProps } from "./filter-navigation";
import { useStyles } from "./styles";

/**
 * Cursor stop around a text field of the filter bar. Arrow keys focus the wrapper: the field
 * is highlighted as on hover, but the text is not edited; Enter or Space moves focus into the
 * nested input. A mouse click goes straight into the input.
 */
export function FilterFieldStop({ children }: { children: ReactNode }) {
  const { styles } = useStyles();
  return (
    <span {...filterStopProps} {...{ [FILTER_FIELD_ATTRIBUTE]: "" }} className={styles.fieldStop}>
      {children}
    </span>
  );
}
