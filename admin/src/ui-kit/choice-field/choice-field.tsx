"use client";

import { useContext, useEffect, useRef, type ReactNode } from "react";
import { Avatar, ConfigProvider, Flex, Radio, Segmented, Typography } from "antd";
import { createStyles } from "antd-style";
import { ConsequencePanel } from "./consequence-panel";

/** antd class prefixes are taken from `ConfigProvider` so that styles do not break when `prefixCls` changes. */
interface StyleProps {
  avatarCls: string;
  radioButtonCls: string;
}

const useStyles = createStyles(({ token }, { avatarCls, radioButtonCls }: StyleProps) => ({
  cards: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: token.marginSM,
  },
  twoColumns: {
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    [`@media (max-width: ${token.screenSMMax}px)`]: {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  option: {
    width: "100%",
    height: "auto",
    minHeight: token.controlHeightLG,
    padding: token.paddingSM,
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-start",
    textAlign: "left",
    whiteSpace: "normal",
    borderRadius: token.borderRadius,
    "&::before": {
      display: "none",
    },
    [`&:hover .${avatarCls}`]: {
      background: token.colorPrimaryBg,
      color: token.colorPrimaryHover,
    },
    [`&.${radioButtonCls}-wrapper-checked .${avatarCls}`]: {
      background: token.colorPrimaryBg,
      color: token.colorPrimary,
    },
    [`&.${radioButtonCls}-wrapper-checked:hover .${avatarCls}`]: {
      background: token.colorPrimaryBg,
      color: token.colorPrimaryHover,
    },
  },
  content: {
    minWidth: 0,
    display: "flex",
    alignItems: "center",
    gap: token.marginSM,
  },
  copy: {
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
  },
  title: {
    color: "inherit",
    fontSize: token.fontSize,
    fontWeight: token.fontWeightStrong,
    lineHeight: token.lineHeight,
  },
  description: {
    color: "inherit",
    fontSize: token.fontSizeSM,
    lineHeight: token.lineHeightSM,
    opacity: 0.75,
  },
  avatar: {
    flex: `0 0 ${token.controlHeightLG}px`,
    background: token.colorFillQuaternary,
    color: token.colorText,
    transition: `background ${token.motionDurationMid}, color ${token.motionDurationMid}`,
  },
  consequence: {
    marginTop: token.marginXS,
  },
  list: {
    display: "flex",
    flexDirection: "column",
    gap: token.marginXS,
    width: "100%",
  },
  listItem: {
    width: "100%",
    padding: `${token.paddingXS}px ${token.paddingSM}px`,
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: token.borderRadius,
  },
  listItemChecked: {
    borderColor: token.colorPrimary,
    background: token.colorPrimaryBg,
  },
  listRadio: {
    display: "flex",
    alignItems: "flex-start",
    width: "100%",
    margin: 0,
  },
  listContent: {
    marginTop: token.marginSM,
    paddingInlineStart: token.controlInteractiveSize + token.marginXS,
  },
}));

export type ChoiceVariant = "segmented" | "cards" | "list";

export interface ChoiceOption<T extends string> {
  value: T;
  label: ReactNode;
  /** Explanation below the name (cards, list) */
  description?: ReactNode;
  /** Icon (cards, segmented) */
  icon?: ReactNode;
  /** Consequences of the choice; shown in `ConsequencePanel` below the field when `showConsequence` is set */
  consequence?: ReactNode;
  /** `warning` for a choice with irreversible consequences */
  consequenceTone?: "default" | "warning";
  /** Fields inside the card of the selected option (list), for example a block reason */
  content?: ReactNode;
  disabled?: boolean;
}

export interface ChoiceFieldProps<T extends string> {
  value?: T;
  options: readonly ChoiceOption<T>[];
  onChange: (value: T) => void;
  /** `segmented` for short labels, `cards` for large options with icons, `list` for long descriptions */
  variant?: ChoiceVariant;
  ariaLabel: string;
  /** Number of columns for `cards` */
  columns?: 1 | 2;
  /** Shows the `consequence` of the selected option below the field */
  showConsequence?: boolean;
  disabled?: boolean;
  /** Focus the selected (otherwise the first available) option on mount */
  autoFocus?: boolean;
  testId?: string;
  getOptionTestId?: (value: T) => string;
}

/** Choice of one option out of several: segmented, cards or list. */
export function ChoiceField<T extends string>({
  value,
  options,
  onChange,
  variant = "segmented",
  ariaLabel,
  columns = 1,
  showConsequence = false,
  disabled = false,
  autoFocus = false,
  testId,
  getOptionTestId,
}: ChoiceFieldProps<T>) {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!autoFocus) {
      return;
    }
    const inputs = rootRef.current?.querySelectorAll<HTMLInputElement>("input:not(:disabled)");
    const target = Array.from(inputs ?? []).find((input) => input.checked) ?? inputs?.[0];
    target?.focus();
  }, [autoFocus]);
  const { getPrefixCls } = useContext(ConfigProvider.ConfigContext);
  const { styles, cx } = useStyles({
    avatarCls: getPrefixCls("avatar"),
    radioButtonCls: getPrefixCls("radio-button"),
  });
  const selected = options.find((option) => option.value === value);

  const control = (() => {
    if (variant === "segmented") {
      return (
        <Segmented<T>
          block
          aria-label={ariaLabel}
          value={value}
          disabled={disabled}
          data-testid={testId}
          onChange={onChange}
          options={options.map((option) => ({
            value: option.value,
            disabled: option.disabled,
            icon: option.icon,
            label: <span data-testid={getOptionTestId?.(option.value)}>{option.label}</span>,
          }))}
        />
      );
    }
    if (variant === "list") {
      return (
        <Radio.Group
          className={styles.list}
          aria-label={ariaLabel}
          value={value}
          disabled={disabled}
          data-testid={testId}
          onChange={(event) => onChange(event.target.value as T)}
        >
          {options.map((option) => {
            const checked = option.value === value;
            return (
              <div
                key={option.value}
                className={cx(styles.listItem, checked && styles.listItemChecked)}
              >
                <Radio
                  value={option.value}
                  disabled={option.disabled}
                  className={styles.listRadio}
                  data-testid={getOptionTestId?.(option.value)}
                >
                  <Flex vertical>
                    <Typography.Text strong>{option.label}</Typography.Text>
                    {option.description ? (
                      <Typography.Text type="secondary">{option.description}</Typography.Text>
                    ) : null}
                  </Flex>
                </Radio>
                {checked && option.content ? (
                  <div className={styles.listContent}>{option.content}</div>
                ) : null}
              </div>
            );
          })}
        </Radio.Group>
      );
    }
    return (
      <Radio.Group
        className={cx(styles.cards, columns === 2 && styles.twoColumns)}
        aria-label={ariaLabel}
        value={value}
        disabled={disabled}
        data-testid={testId}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {options.map((option) => (
          <Radio.Button
            key={option.value}
            value={option.value}
            className={styles.option}
            disabled={option.disabled}
            data-testid={getOptionTestId?.(option.value)}
          >
            <span className={styles.content}>
              {option.icon ? (
                <Avatar shape="square" size="large" icon={option.icon} className={styles.avatar} />
              ) : null}
              <span className={styles.copy}>
                <Typography.Text className={styles.title}>{option.label}</Typography.Text>
                {option.description ? (
                  <Typography.Text className={styles.description}>
                    {option.description}
                  </Typography.Text>
                ) : null}
              </span>
            </span>
          </Radio.Button>
        ))}
      </Radio.Group>
    );
  })();

  return (
    <Flex vertical ref={rootRef}>
      {control}
      {showConsequence ? (
        <ConsequencePanel
          tone={selected?.consequenceTone}
          className={styles.consequence}
          testId={testId ? `${testId}-consequence` : undefined}
        >
          {selected?.consequence}
        </ConsequencePanel>
      ) : null}
    </Flex>
  );
}
