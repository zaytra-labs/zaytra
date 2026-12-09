import { useIntl } from "react-intl";
import { filterTypeLabels } from "../../core/filter-type-labels";
import { FilterType } from "../../core/types";
import { useStyles } from "./styles";

export function FilterTypeLabel({
  type,
  align = "end",
}: {
  type: FilterType;
  align?: "end" | "start";
}) {
  const intl = useIntl();
  const { styles, cx } = useStyles();
  const displayType = type === FilterType.Integer ? FilterType.Number : type;

  return (
    <span
      className={cx(styles.typeColor, align === "end" ? styles.rowType : styles.descriptionType)}
      data-filter-type={displayType}
    >
      {intl.formatMessage({ id: filterTypeLabels[displayType] }).toLocaleLowerCase(intl.locale)}
    </span>
  );
}
