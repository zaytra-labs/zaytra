import { useIntl } from "react-intl";
import { filterTypeLabels } from "../../core/filter-type-labels";
import { FilterType } from "../../core/types";
import { filterStyles as styles } from "./styles";

export function FilterTypeLabel({ type }: { type: FilterType }) {
  const intl = useIntl();
  const displayType = type === FilterType.Integer ? FilterType.Number : type;

  return (
    <span className={styles.rowType} data-filter-type={displayType}>
      {intl.formatMessage({ id: filterTypeLabels[displayType] }).toLocaleLowerCase(intl.locale)}
    </span>
  );
}
