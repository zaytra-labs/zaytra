import type { IntlShape } from "react-intl";
import type { IRuleOperator, TStandardRuleOperator } from "./types";

/** Literal keys: `extract-messages` does not find dynamic ids */
const OPERATOR_MESSAGE_IDS = {
  eq: "admin.core.ruleBuilder.operator.eq",
  ne: "admin.core.ruleBuilder.operator.ne",
  in: "admin.core.ruleBuilder.operator.in",
  gt: "admin.core.ruleBuilder.operator.gt",
  gte: "admin.core.ruleBuilder.operator.gte",
  lt: "admin.core.ruleBuilder.operator.lt",
  lte: "admin.core.ruleBuilder.operator.lte",
} satisfies Record<TStandardRuleOperator, string>;

/** Standard operators with localized labels; the domain may take them and override `value`. */
export function standardRuleOperators(
  intl: IntlShape,
): Record<TStandardRuleOperator, IRuleOperator> {
  const label = (key: TStandardRuleOperator) =>
    intl.formatMessage({ id: OPERATOR_MESSAGE_IDS[key] });
  return {
    eq: { value: "eq", label: label("eq") },
    ne: { value: "ne", label: label("ne") },
    in: { value: "in", label: label("in"), multiple: true },
    gt: { value: "gt", label: label("gt") },
    gte: { value: "gte", label: label("gte") },
    lt: { value: "lt", label: label("lt") },
    lte: { value: "lte", label: label("lte") },
  };
}
