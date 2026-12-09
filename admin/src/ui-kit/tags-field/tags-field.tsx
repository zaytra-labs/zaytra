"use client";

import type { ReactNode } from "react";
import { Alert, Flex, Select } from "antd";

export interface ITagsFieldOption {
  value: string;
  label: string;
}

export interface ITagsFieldProps {
  value?: string[];
  onChange?: (value: string[]) => void;
  onBlur?: () => void;
  /** Available options (tags, groups, segments); may be empty for `mode="tags"` */
  options?: readonly ITagsFieldOption[];
  /** `multiple` picks from the list; `tags` also allows entering custom values */
  mode?: "multiple" | "tags";
  loading?: boolean;
  /**
   * The list or the assignments are not fully loaded: a `truncatedMessage` warning is shown above the field,
   * and the field is locked so that saving does not erase invisible values.
   */
  truncated?: boolean;
  truncatedMessage?: ReactNode;
  placeholder?: string;
  disabled?: boolean;
  /** Status from `RhfField` */
  status?: "error" | "warning";
  id?: string;
  testId?: string;
  /** Maximum number of chips in the field before collapsing into "+N"; all are shown by default */
  maxTagCount?: number | "responsive";
}

/**
 * Multi-select of tags, groups and segments: chips of the selected values, search by label and
 * a warning about list truncation. A controlled component, suitable for `RhfField`.
 */
export function TagsField({
  value,
  onChange,
  onBlur,
  options,
  mode = "multiple",
  loading = false,
  truncated = false,
  truncatedMessage,
  placeholder,
  disabled = false,
  status,
  id,
  testId,
  maxTagCount,
}: ITagsFieldProps) {
  return (
    <Flex vertical gap={8}>
      {truncated && truncatedMessage ? (
        <Alert type="warning" showIcon message={truncatedMessage} />
      ) : null}
      <Select<string[]>
        id={id}
        mode={mode}
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        options={options ? [...options] : undefined}
        loading={loading}
        disabled={disabled || truncated}
        status={status}
        placeholder={placeholder}
        maxTagCount={maxTagCount}
        showSearch
        optionFilterProp="label"
        style={{ width: "100%" }}
        data-testid={testId}
      />
    </Flex>
  );
}
