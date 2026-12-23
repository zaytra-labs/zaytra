"use client";

import { useId, useMemo, type ReactNode } from "react";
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
import { Text, Badge, Button, cn, SelectField, SegmentedControl } from "zaytra/admin";

/** Literal keys: `extract-messages` does not find dynamic ids */
const ISSUE_MESSAGE_IDS = {
  unknownField: "admin.core.ruleBuilder.issue.unknownField",
  invalidOperator: "admin.core.ruleBuilder.issue.invalidOperator",
  invalidValue: "admin.core.ruleBuilder.issue.invalidValue",
  emptyGroup: "admin.core.ruleBuilder.issue.emptyGroup",
  tooDeep: "admin.core.ruleBuilder.issue.tooDeep",
  tooManyConditions: "admin.core.ruleBuilder.issue.tooManyConditions",
} satisfies Record<TRuleIssueCode, string>;

const styles = {
  group: "px-4 border-l-2 border-l-input min-w-0",
  rootHeader: "data-[nested=true]:ps-4.5",
  addButton: "px-0",
  row: "grid grid-cols-[minmax(140px,_.9fr)_minmax(110px,_.55fr)_minmax(0,_1.6fr)_auto] gap-3 items-start [&_>_*]:min-w-0 max-md:grid-cols-[minmax(0,_1fr)_auto] max-md:[&_>_:nth-child(3)]:col-span-full max-md:[&_>_:nth-child(3)]:row-[2]",
  actions: "flex items-center justify-end gap-1",
};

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
    <div className="flex flex-col gap-3" data-testid={testId}>
      <RuleGroupView
        node={value}
        level={0}
        path={[]}
        ctx={ctx}
        onChange={(next) => onChange?.(next as IRuleGroup)}
      />
      {maxConditions !== undefined && ctx.total >= maxConditions && !readOnly ? (
        <Text tone="secondary">
          {intl.formatMessage(
            { id: "admin.core.ruleBuilder.conditionsLimit" },
            { count: maxConditions },
          )}
        </Text>
      ) : null}
    </div>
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
  const showRemove = onRemove !== undefined && !ctx.readOnly;
  if (!negated && !showRemove) {
    return null;
  }
  return (
    <div className={styles.actions}>
      {negated ? (
        <Badge
          variant="muted"
          aria-label={ctx.intl.formatMessage({ id: "admin.core.ruleBuilder.negated" })}
        >
          {ctx.intl.formatMessage({ id: "admin.core.ruleBuilder.not" })}
        </Badge>
      ) : null}
      {showRemove ? (
        <Button
          variant="ghost-destructive"
          size="icon-sm"
          type="button"
          disabled={ctx.disabled}
          aria-label={ctx.intl.formatMessage({
            id: group
              ? "admin.core.ruleBuilder.removeGroup"
              : "admin.core.ruleBuilder.removeCondition",
          })}
          onClick={onRemove}
          data-testid={ctx.testId ? `${ctx.testId}-remove-${pathKey(path)}` : undefined}
        >
          <LuTrash2 />
        </Button>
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
      <div className="flex gap-2 items-center justify-between">
        <Text tone="secondary">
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
        </Text>
        {actions}
      </div>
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
    <SegmentedControl
      size="sm"
      name={matchId}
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
    <Badge variant="info">
      {intl.formatMessage({
        id:
          node.match === "all"
            ? "admin.core.ruleBuilder.matchAllFixed"
            : "admin.core.ruleBuilder.matchAnyFixed",
      })}
    </Badge>
  );

  const emptyMessageId =
    (node.match === "all") !== negated
      ? "admin.core.ruleBuilder.emptyAll"
      : "admin.core.ruleBuilder.emptyAny";

  return (
    <div
      className={cn("flex flex-col gap-3", root ? undefined : styles.group)}
      data-testid={testKey}
    >
      <div
        className={cn(
          "flex gap-3 items-center justify-between flex-wrap",
          root ? styles.rootHeader : undefined,
        )}
        data-nested={root && nested ? "true" : undefined}
      >
        {matchControl}
        <div className="flex gap-2 items-center flex-wrap">
          {!ctx.readOnly && canNest ? (
            <Button
              variant="link"
              type="button"
              className={cn("h-auto px-0", styles.addButton)}
              disabled={!canAdd}
              onClick={addGroup}
              data-testid={ctx.testId ? `${ctx.testId}-add-group` : undefined}
            >
              <LuFolder />
              {intl.formatMessage({ id: "admin.core.ruleBuilder.addGroup" })}
            </Button>
          ) : null}
          {!ctx.readOnly ? (
            <Button
              variant="link"
              type="button"
              className={cn("h-auto px-0", styles.addButton)}
              disabled={!canAdd}
              onClick={addCondition}
              data-testid={
                ctx.testId
                  ? `${ctx.testId}-add-condition${root ? "" : `-${pathKey(path)}`}`
                  : undefined
              }
            >
              <LuPlus />
              {intl.formatMessage({ id: "admin.core.ruleBuilder.addCondition" })}
            </Button>
          ) : null}
          {actions}
        </div>
      </div>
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
          <Text tone="danger" role="alert">
            {intl.formatMessage({ id: "admin.core.ruleBuilder.issue.emptyGroup" })}
          </Text>
        ) : (
          <Text tone="secondary">{intl.formatMessage({ id: emptyMessageId })}</Text>
        )
      ) : null}
    </div>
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
    <div className={cn("flex flex-col gap-1", inset ? styles.group : undefined)}>
      <div className={styles.row} data-testid={testKey}>
        <SelectField
          invalid={!field}
          value={node.field}
          options={fieldOptions}
          disabled={locked}
          aria-label={intl.formatMessage({ id: "admin.core.ruleBuilder.field" })}
          onChange={(key) => {
            const next = key === undefined ? undefined : ctx.fieldsByKey.get(key);
            if (next) {
              onChange(createRuleCondition(next, resolveOperators(next, ctx), node));
            }
          }}
          data-testid={testKey ? `${testKey}-field` : undefined}
        />
        <SelectField
          invalid={Boolean(field && !operatorDefinition)}
          value={operatorDefinition ? node.operator : undefined}
          options={operators.map((operator) => ({ value: operator.value, label: operator.label }))}
          disabled={locked || !field || operators.length <= 1}
          placeholder={intl.formatMessage({ id: "admin.core.ruleBuilder.operatorPlaceholder" })}
          aria-label={intl.formatMessage({ id: "admin.core.ruleBuilder.operatorLabel" })}
          onChange={(next) => {
            if (!field || next === undefined) {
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
        <Text tone="danger" role="alert">
          {intl.formatMessage({ id: ISSUE_MESSAGE_IDS[issues[0]] })}
        </Text>
      ) : null}
    </div>
  );
}
