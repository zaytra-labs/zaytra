"use client";

import { Children, Fragment, cloneElement, isValidElement, useId } from "react";
import type { ReactElement, ReactNode } from "react";
import { Flex, Form, Space, Typography } from "antd";
import { FormattedMessage } from "react-intl";
import type { FormItemProps } from "antd";
import { createStyles, cx } from "antd-style";
import { FieldLabelContent } from "zaytra/admin";
import { LocalizedMessage } from "@/localization";

const useStyles = createStyles(({ token }) => ({
  group: {
    minWidth: 0,
    margin: 0,
    padding: 0,
    border: 0,
  },
  groupLabel: {
    marginBottom: token.marginXS,
    padding: 0,
  },
  groupHelp: {
    marginTop: token.marginXXS,
    color: token.colorTextSecondary,
    fontSize: token.fontSizeSM,
  },
  groupError: {
    color: token.colorError,
  },
}));

export interface FormFieldProps extends Omit<
  FormItemProps,
  "children" | "help" | "htmlFor" | "label" | "required"
> {
  children: ReactNode;
  controlId?: string;
  error?: ReactNode;
  group?: boolean;
  help?: ReactNode;
  label?: ReactNode;
  labelClassName?: string;
  required?: boolean;
}

type ElementProps = Record<string, unknown> & {
  children?: ReactNode;
  id?: string;
  render?: (...args: unknown[]) => ReactNode;
};

function mergeControlProps(
  existingProps: ElementProps,
  controlProps: Record<string, unknown>,
): Record<string, unknown> {
  const describedBy = [existingProps["aria-describedby"], controlProps["aria-describedby"]]
    .filter(Boolean)
    .join(" ");

  return {
    ...controlProps,
    "aria-describedby": describedBy || undefined,
    "aria-invalid":
      controlProps["aria-invalid"] === true || existingProps["aria-invalid"] === true || undefined,
    "aria-required":
      controlProps["aria-required"] === true ||
      existingProps["aria-required"] === true ||
      undefined,
  };
}

function hasControlId(node: ReactNode, controlId: string): boolean {
  return Children.toArray(node).some((child) => {
    if (!isValidElement<ElementProps>(child)) {
      return false;
    }
    return child.props.id === controlId || hasControlId(child.props.children, controlId);
  });
}

function attachControlProps(
  node: ReactNode,
  controlProps: Record<string, unknown>,
  attached: { current: boolean },
): ReactNode {
  return Children.map(node, (child) => {
    if (attached.current || !isValidElement<ElementProps>(child)) {
      return child;
    }

    if (typeof child.props.render === "function") {
      const render = child.props.render;
      attached.current = true;
      return cloneElement(child as ReactElement<ElementProps>, {
        render: (...args: unknown[]) =>
          attachControlProps(render(...args), controlProps, { current: false }),
      });
    }

    const isLayout =
      child.type === Fragment ||
      child.type === Flex ||
      child.type === Space ||
      child.type === Space.Compact ||
      (typeof child.type === "string" && ["div", "section", "fieldset"].includes(child.type));

    if (isLayout) {
      return cloneElement(child as ReactElement<ElementProps>, {
        children: attachControlProps(child.props.children, controlProps, attached),
      });
    }

    // The label is the control's content, not a place for its DOM attributes.
    if (
      child.type === FormattedMessage ||
      child.type === Typography.Text ||
      child.type === Typography.Paragraph ||
      child.type === Typography.Title ||
      (typeof child.type === "string" &&
        !["input", "textarea", "select", "button"].includes(child.type))
    ) {
      return child;
    }

    attached.current = true;
    return cloneElement(
      child as ReactElement<ElementProps>,
      mergeControlProps(child.props, controlProps),
    );
  });
}

function attachControlPropsById(
  node: ReactNode,
  controlId: string,
  controlProps: Record<string, unknown>,
): ReactNode {
  return Children.map(node, (child) => {
    if (!isValidElement<ElementProps>(child)) {
      return child;
    }

    if (child.props.id === controlId) {
      return cloneElement(
        child as ReactElement<ElementProps>,
        mergeControlProps(child.props, controlProps),
      );
    }

    if (typeof child.props.render === "function") {
      const render = child.props.render;
      return cloneElement(child as ReactElement<ElementProps>, {
        render: (...args: unknown[]) =>
          attachControlPropsById(render(...args), controlId, controlProps),
      });
    }

    if (child.props.children != null) {
      return cloneElement(child as ReactElement<ElementProps>, {
        children: attachControlPropsById(child.props.children, controlId, controlProps),
      });
    }

    return child;
  });
}

export function FormField({
  children,
  controlId,
  error,
  group = false,
  help,
  label,
  labelClassName,
  layout = "vertical",
  required = false,
  validateStatus,
  ...props
}: FormFieldProps) {
  const { styles } = useStyles();
  const generatedId = useId();
  const resolvedControlId = controlId ?? `form-field-${generatedId}`;
  const message = error ?? help;
  const descriptionId = message ? `${resolvedControlId}-description` : undefined;
  const controlProps = {
    id: resolvedControlId,
    "aria-describedby": descriptionId,
    "aria-invalid": error ? true : undefined,
    "aria-required": required || undefined,
  };
  const accessibleChildren = hasControlId(children, resolvedControlId)
    ? attachControlPropsById(children, resolvedControlId, controlProps)
    : attachControlProps(children, controlProps, { current: false });
  const labelContent =
    label == null ? null : (
      <FieldLabelContent className={labelClassName} required={required}>
        {label}
      </FieldLabelContent>
    );

  if (group) {
    return (
      <fieldset
        aria-describedby={descriptionId}
        aria-invalid={error ? true : undefined}
        aria-required={required || undefined}
        className={cx(styles.group, props.className)}
      >
        {labelContent ? <legend className={styles.groupLabel}>{labelContent}</legend> : null}
        {children}
        {message ? (
          <div
            id={descriptionId}
            className={cx(styles.groupHelp, error ? styles.groupError : undefined)}
            role={error ? "alert" : undefined}
          >
            <LocalizedMessage value={message} />
          </div>
        ) : null}
      </fieldset>
    );
  }

  return (
    <Form.Item
      {...props}
      layout={layout}
      help={
        message ? (
          <span id={descriptionId} role={error ? "alert" : undefined}>
            <LocalizedMessage value={message} />
          </span>
        ) : undefined
      }
      htmlFor={label == null ? undefined : resolvedControlId}
      label={labelContent ?? undefined}
      required={false}
      validateStatus={error ? "error" : validateStatus}
    >
      {accessibleChildren}
    </Form.Item>
  );
}
