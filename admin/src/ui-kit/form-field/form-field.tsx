"use client";

import { Children, Fragment, cloneElement, isValidElement, useId } from "react";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import { FormattedMessage } from "react-intl";
import { FieldLabelContent, Label, Paragraph, Text, Title, cn } from "zaytra/admin";
import { LocalizedMessage } from "@/localization";

const styles = {
  field: "flex min-w-0 flex-col",
  label: "pb-2 text-sm leading-[1.5715]",
  help: "mt-1.5 text-sm text-muted-foreground",
  error: "text-destructive",
  group: "min-w-0 m-0 p-0 border-0",
  groupLabel: "mb-2 p-0",
  groupHelp: "mt-1.5 text-sm text-muted-foreground",
  groupError: "text-destructive",
};

export interface FormFieldProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  "data-testid"?: string;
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
      (typeof child.type === "string" && ["div", "section", "fieldset"].includes(child.type));

    if (isLayout) {
      return cloneElement(child as ReactElement<ElementProps>, {
        children: attachControlProps(child.props.children, controlProps, attached),
      });
    }

    // The label is the control's content, not a place for its DOM attributes.
    if (
      child.type === FormattedMessage ||
      child.type === Text ||
      child.type === Paragraph ||
      child.type === Title ||
      child.type === Label ||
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
  required = false,
  className,
  style,
  "data-testid": testId,
}: FormFieldProps) {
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
      <FieldLabelContent
        className={cn(error ? "[&&]:text-destructive" : undefined, labelClassName)}
        required={required}
      >
        {label}
      </FieldLabelContent>
    );

  if (group) {
    return (
      <fieldset
        aria-describedby={descriptionId}
        aria-invalid={error ? true : undefined}
        aria-required={required || undefined}
        className={cn(styles.group, className)}
        style={style}
        data-testid={testId}
      >
        {labelContent ? <legend className={styles.groupLabel}>{labelContent}</legend> : null}
        {children}
        {message ? (
          <div
            id={descriptionId}
            className={cn(styles.groupHelp, error ? styles.groupError : undefined)}
            role={error ? "alert" : undefined}
          >
            <LocalizedMessage value={message} />
          </div>
        ) : null}
      </fieldset>
    );
  }

  return (
    <div
      data-slot="form-field"
      className={cn(styles.field, className)}
      style={style}
      data-testid={testId}
    >
      {labelContent ? (
        <label htmlFor={resolvedControlId} className={styles.label}>
          {labelContent}
        </label>
      ) : null}
      {accessibleChildren}
      {message ? (
        <div
          id={descriptionId}
          role={error ? "alert" : undefined}
          className={cn(styles.help, error ? styles.error : undefined)}
        >
          <LocalizedMessage value={message} />
        </div>
      ) : null}
    </div>
  );
}
