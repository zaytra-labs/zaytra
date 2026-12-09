"use client";

import { useId, useMemo, type ReactNode } from "react";
import { Button, Flex, Segmented, Select, Tag, Typography } from "antd";
import { createStyles } from "antd-style";
import { LuFolder, LuPlus, LuTrash2 } from "react-icons/lu";
import { useIntl, type IntlShape } from "react-intl";
import { RuleValueEditor } from "./rule-value-editor";
import {
  coerceOperatorValue,
  countConditions,
  createRuleCondition,
  createRuleGroup,
  DEFAULT_OPERATOR_KEYS,
  isRuleGroup,
  validateRuleTree,
} from "./rule-tree";
import { standardRuleOperators } from "./standard-operators";
import type {
  IRuleCondition,
  IRuleField,
  IRuleGroup,
  IRuleOperator,
  TRuleIssueCode,
  TRuleNode,
  TStandardRuleOperator,
} from "./types";

/** Literal keys: `extract-messages` does not find dynamic ids */
const ISSUE_MESSAGE_IDS = {
  unknownField: "admin.core.ruleBuilder.issue.unknownField",
  invalidOperator: "admin.core.ruleBuilder.issue.invalidOperator",
  invalidValue: "admin.core.ruleBuilder.issue.invalidValue",
  emptyGroup: "admin.core.ruleBuilder.issue.emptyGroup",
  tooDeep: "admin.core.ruleBuilder.issue.tooDeep",
  tooManyConditions: "admin.core.ruleBuilder.issue.tooManyConditions",
} satisfies Record<TRuleIssueCode, string>;

const useStyles = createStyles(({ token }) => ({
  group: {
    paddingInline: token.padding,
    borderLeft: `2px solid ${token.colorBorder}`,
    minWidth: 0,
  },
  rootHeader: {
    "&[data-nested='true']": { paddingInlineStart: 18 },
  },
  addButton: { paddingInline: 0 },
  row: {
    display: "grid",
    gridTemplateColumns: "minmax(140px, .9fr) minmax(110px, .55fr) minmax(0, 1.6fr) auto",
    gap: token.paddingSM,
    alignItems: "start",
    "& > *": { minWidth: 0 },
    "& .ant-select, & .ant-input-number": { width: "100%" },
    [`@media (max-width: ${token.screenSMMax}px)`]: {
      gridTemplateColumns: "minmax(0, 1fr) auto",
      "& > :nth-child(3)": { gridColumn: "1 / -1", gridRow: 2 },
    },
  },
  actions: { display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 4 },
}));

interface IBuilderContext {
  intl: IntlShape;
  fields: IRuleField[];
  fieldsByKey: Map<string, IRuleField>;
  standard: Record<TStandardRuleOperator, IRuleOperator>;
  maxGroupLevels: number;
  maxConditions?: number;
  total: number;
  allowMatchChange: boolean;
  disabled: boolean;
  readOnly: boolean;
  showErrors: boolean;
  issues: Map<string, TRuleIssueCode[]>;
  testId?: string;
}

const pathKey = (path: number[]) => path.join("-");

function resolveOperators(field: IRuleField, ctx: IBuilderContext): IRuleOperator[] {
  return field.operators ?? DEFAULT_OPERATOR_KEYS[field.type].map((key) => ctx.standard[key]);
}

export interface IRuleBuilderProps {
  /** Condition tree; the root is a group. Controlled value */
  value: IRuleGroup;
  onChange?: (value: IRuleGroup) => void;
  /** Registry of fields, operators and value editors from the domain */
  fields: IRuleField[];
  /** Number of group levels, including the root: 1 is a flat list without nested groups; 2 by default */
  maxGroupLevels?: number;
  /** Limit of conditions in the whole tree; when reached, the add buttons are disabled */
  maxConditions?: number;
  /** `false` means AND/OR cannot be toggled and a label is shown (an "all conditions at once" list) */
  allowMatchChange?: boolean;
  disabled?: boolean;
  /** Read-only mode: all fields are disabled, there are no add or remove buttons */
  readOnly?: boolean;
  /** Highlights incomplete and invalid conditions and shows the reason below the row */
  showErrors?: boolean;
  testId?: string;
}

/**
 * Rule builder: a condition tree with AND/OR groups; a condition row is field, operator, value.
 * Knows nothing about the domain or GraphQL: fields, operators and editors for complex values come in `fields`.
 */
export function RuleBuilder({
  value,
  onChange,
  fields,
  maxGroupLevels = 2,
  maxConditions,
  allowMatchChange = true,
  disabled = false,
  readOnly = false,
  showErrors = false,
  testId,
}: IRuleBuilderProps) {
  const intl = useIntl();
  const ctx = useMemo<IBuilderContext>(() => {
    const issues = new Map<string, TRuleIssueCode[]>();
    if (showErrors) {
      for (const issue of validateRuleTree(value, { fields, maxGroupLevels })) {
        const key = pathKey(issue.path);
        issues.set(key, [...(issues.get(key) ?? []), issue.code]);
      }
    }
    return {
      intl,
      fields,
      fieldsByKey: new Map(fields.map((field) => [field.key, field])),
      standard: standardRuleOperators(intl),
      maxGroupLevels,
      maxConditions,
      total: countConditions(value),
      allowMatchChange,
      disabled,
      readOnly,
      showErrors,
      issues,
      testId,
    };
  }, [
    intl,
    value,
    fields,
    maxGroupLevels,
    maxConditions,
    allowMatchChange,
    disabled,
    readOnly,
    showErrors,
    testId,
  ]);

  return (
    <Flex vertical gap={12} data-testid={testId}>
      <RuleGroupView
        node={value}
        level={0}
        path={[]}
        ctx={ctx}
        onChange={(next) => onChange?.(next as IRuleGroup)}
      />
      {maxConditions !== undefined && ctx.total >= maxConditions && !readOnly ? (
        <Typography.Text type="secondary">
          {intl.formatMessage(
            { id: "admin.core.ruleBuilder.conditionsLimit" },
            { count: maxConditions },
          )}
        </Typography.Text>
      ) : null}
    </Flex>
  );
}

function NodeActions({
  negated,
  group,
  path,
  ctx,
  onRemove,
}: {
  negated: boolean;
  group: boolean;
  path: number[];
  ctx: IBuilderContext;
  onRemove?: () => void;
}) {
  const { styles } = useStyles();
  const showRemove = onRemove !== undefined && !ctx.readOnly;
  if (!negated && !showRemove) {
    return null;
  }
  return (
    <div className={styles.actions}>
      {negated ? (
        <Tag aria-label={ctx.intl.formatMessage({ id: "admin.core.ruleBuilder.negated" })}>
          {ctx.intl.formatMessage({ id: "admin.core.ruleBuilder.not" })}
        </Tag>
      ) : null}
      {showRemove ? (
        <Button
          type="text"
          danger
          size="small"
          icon={<LuTrash2 />}
          disabled={ctx.disabled}
          aria-label={ctx.intl.formatMessage({
            id: group
              ? "admin.core.ruleBuilder.removeGroup"
              : "admin.core.ruleBuilder.removeCondition",
          })}
          onClick={onRemove}
          data-testid={ctx.testId ? `${ctx.testId}-remove-${pathKey(path)}` : undefined}
        />
      ) : null}
    </div>
  );
}

interface INodeViewProps<TNode extends TRuleNode> {
  node: TNode;
  level: number;
  path: number[];
  ctx: IBuilderContext;
  onChange: (next: TRuleNode) => void;
  onRemove?: () => void;
}

function RuleNodeView(props: INodeViewProps<TRuleNode>) {
  return isRuleGroup(props.node) ? (
    <RuleGroupView {...props} node={props.node} />
  ) : (
    <RuleConditionView {...props} node={props.node} />
  );
}

function RuleGroupView({ node, level, path, ctx, onChange, onRemove }: INodeViewProps<IRuleGroup>) {
  const { styles } = useStyles();
  const matchId = useId();
  const { intl } = ctx;
  const root = level === 0;
  const negated = node.negated === true;
  const locked = ctx.disabled || ctx.readOnly;
  const testKey = ctx.testId ? `${ctx.testId}-group-${root ? "root" : pathKey(path)}` : undefined;
  const actions = <NodeActions negated={negated} group path={path} ctx={ctx} onRemove={onRemove} />;

  // A group deeper than the allowed level is not editable: a summary is shown with the option to remove it.
  if (level >= ctx.maxGroupLevels) {
    return (
      <Flex align="center" justify="space-between" gap={8}>
        <Typography.Text type="secondary">
          {intl.formatMessage({
            id: negated ? "admin.core.ruleBuilder.excludedGroup" : "admin.core.ruleBuilder.group",
          })}
          {" · "}
          {intl.formatMessage({
            id:
              node.match === "all"
                ? "admin.core.ruleBuilder.allConditions"
                : "admin.core.ruleBuilder.atLeastOneCondition",
          })}
        </Typography.Text>
        {actions}
      </Flex>
    );
  }

  const limitReached = ctx.maxConditions !== undefined && ctx.total >= ctx.maxConditions;
  const firstField = ctx.fields.find((field) => !field.hidden);
  const canAdd = !ctx.disabled && !limitReached && firstField !== undefined;
  const canNest = level + 1 < ctx.maxGroupLevels;
  const nested = ctx.maxGroupLevels > 1;
  const groupIssues = ctx.issues.get(pathKey(path)) ?? [];

  const addCondition = () => {
    if (!firstField) {
      return;
    }
    const operators = resolveOperators(firstField, ctx);
    onChange({ ...node, children: [...node.children, createRuleCondition(firstField, operators)] });
  };
  const addGroup = () => {
    if (!firstField) {
      return;
    }
    const condition = createRuleCondition(firstField, resolveOperators(firstField, ctx));
    onChange({ ...node, children: [...node.children, createRuleGroup("all", [condition])] });
  };

  const matchControl = ctx.allowMatchChange ? (
    <Segmented
      name={matchId}
      size="small"
      disabled={locked}
      aria-label={intl.formatMessage({
        id: root
          ? "admin.core.ruleBuilder.matchConditions"
          : "admin.core.ruleBuilder.groupMatching",
      })}
      value={node.match}
      options={[
        {
          value: "all",
          label: intl.formatMessage({ id: "admin.core.ruleBuilder.and" }),
          title: intl.formatMessage({ id: "admin.core.ruleBuilder.allConditionsMustMatch" }),
        },
        {
          value: "any",
          label: intl.formatMessage({ id: "admin.core.ruleBuilder.or" }),
          title: intl.formatMessage({ id: "admin.core.ruleBuilder.atLeastOneConditionMustMatch" }),
        },
      ]}
      onChange={(match) => onChange({ ...node, match: match as IRuleGroup["match"] })}
      data-testid={testKey ? `${testKey}-match` : undefined}
    />
  ) : (
    <Tag color="blue" variant="outlined">
      {intl.formatMessage({
        id:
          node.match === "all"
            ? "admin.core.ruleBuilder.matchAllFixed"
            : "admin.core.ruleBuilder.matchAnyFixed",
      })}
    </Tag>
  );

  const emptyMessageId =
    (node.match === "all") !== negated
      ? "admin.core.ruleBuilder.emptyAll"
      : "admin.core.ruleBuilder.emptyAny";

  return (
    <Flex vertical gap={12} className={root ? undefined : styles.group} data-testid={testKey}>
      <Flex
        className={root ? styles.rootHeader : undefined}
        data-nested={root && nested ? "true" : undefined}
        gap={12}
        align="center"
        justify="space-between"
        wrap
      >
        {matchControl}
        <Flex gap={8} align="center" wrap>
          {!ctx.readOnly && canNest ? (
            <Button
              className={styles.addButton}
              color="default"
              variant="link"
              icon={<LuFolder />}
              disabled={!canAdd}
              onClick={addGroup}
              data-testid={ctx.testId ? `${ctx.testId}-add-group` : undefined}
            >
              {intl.formatMessage({ id: "admin.core.ruleBuilder.addGroup" })}
            </Button>
          ) : null}
          {!ctx.readOnly ? (
            <Button
              className={styles.addButton}
              color="default"
              variant="link"
              icon={<LuPlus />}
              disabled={!canAdd}
              onClick={addCondition}
              data-testid={
                ctx.testId
                  ? `${ctx.testId}-add-condition${root ? "" : `-${pathKey(path)}`}`
                  : undefined
              }
            >
              {intl.formatMessage({ id: "admin.core.ruleBuilder.addCondition" })}
            </Button>
          ) : null}
          {actions}
        </Flex>
      </Flex>
      {node.children.map((child, index) => (
        <RuleNodeView
          key={child.id ?? `index-${index}`}
          node={child}
          level={level + 1}
          path={[...path, index]}
          ctx={ctx}
          onChange={(next) =>
            onChange({
              ...node,
              children: node.children.map((item, itemIndex) => (itemIndex === index ? next : item)),
            })
          }
          onRemove={() =>
            onChange({
              ...node,
              children: node.children.filter((_, itemIndex) => itemIndex !== index),
            })
          }
        />
      ))}
      {node.children.length === 0 ? (
        groupIssues.includes("emptyGroup") ? (
          <Typography.Text type="danger" role="alert">
            {intl.formatMessage({ id: "admin.core.ruleBuilder.issue.emptyGroup" })}
          </Typography.Text>
        ) : (
          <Typography.Text type="secondary">
            {intl.formatMessage({ id: emptyMessageId })}
          </Typography.Text>
        )
      ) : null}
    </Flex>
  );
}

function RuleConditionView({
  node,
  level,
  path,
  ctx,
  onChange,
  onRemove,
}: INodeViewProps<IRuleCondition>) {
  const { styles } = useStyles();
  const { intl } = ctx;
  const locked = ctx.disabled || ctx.readOnly;
  const field = ctx.fieldsByKey.get(node.field);
  const operators = field ? resolveOperators(field, ctx) : [];
  const operatorDefinition = operators.find((operator) => operator.value === node.operator);
  const issues = ctx.issues.get(pathKey(path)) ?? [];
  const invalid = issues.length > 0;
  const testKey = ctx.testId ? `${ctx.testId}-condition-${pathKey(path)}` : undefined;
  const inset = level === 1 && ctx.maxGroupLevels > 1;

  const fieldOptions = ctx.fields
    .filter((item) => !item.hidden || item.key === node.field)
    .map((item) => ({ value: item.key, label: item.label }));
  if (!field) {
    fieldOptions.push({
      value: node.field,
      label: intl.formatMessage({ id: "admin.core.ruleBuilder.unknownField" }),
    });
  }

  const valueContext = field
    ? {
        field,
        operator: node.operator,
        operatorDefinition,
        value: node.value,
        onChange: (value: unknown) => onChange({ ...node, value }),
        disabled: locked,
        invalid,
        testId: testKey ? `${testKey}-value` : undefined,
      }
    : undefined;
  let valueNode: ReactNode = null;
  if (valueContext && !operatorDefinition?.unary) {
    valueNode = field?.renderValue ? (
      field.renderValue(valueContext)
    ) : (
      <RuleValueEditor {...valueContext} />
    );
  }

  return (
    <Flex vertical gap={4} className={inset ? styles.group : undefined}>
      <div className={styles.row} data-testid={testKey}>
        <Select
          value={node.field}
          options={fieldOptions}
          disabled={locked}
          status={!field ? "error" : undefined}
          aria-label={intl.formatMessage({ id: "admin.core.ruleBuilder.field" })}
          onChange={(key) => {
            const next = ctx.fieldsByKey.get(key);
            if (next) {
              onChange(createRuleCondition(next, resolveOperators(next, ctx), node));
            }
          }}
          data-testid={testKey ? `${testKey}-field` : undefined}
        />
        <Select
          value={operatorDefinition ? node.operator : undefined}
          options={operators.map((operator) => ({ value: operator.value, label: operator.label }))}
          disabled={locked || !field || operators.length <= 1}
          status={field && !operatorDefinition ? "error" : undefined}
          placeholder={intl.formatMessage({ id: "admin.core.ruleBuilder.operatorPlaceholder" })}
          aria-label={intl.formatMessage({ id: "admin.core.ruleBuilder.operatorLabel" })}
          onChange={(next) => {
            if (!field) {
              return;
            }
            const definition = operators.find((operator) => operator.value === next);
            onChange({
              ...node,
              operator: next,
              value: coerceOperatorValue(field, definition, node.value),
            });
          }}
          data-testid={testKey ? `${testKey}-operator` : undefined}
        />
        <div>{valueNode}</div>
        <NodeActions
          negated={node.negated === true}
          group={false}
          path={path}
          ctx={ctx}
          onRemove={onRemove}
        />
      </div>
      {invalid ? (
        <Typography.Text type="danger" role="alert">
          {intl.formatMessage({ id: ISSUE_MESSAGE_IDS[issues[0]] })}
        </Typography.Text>
      ) : null}
    </Flex>
  );
}
