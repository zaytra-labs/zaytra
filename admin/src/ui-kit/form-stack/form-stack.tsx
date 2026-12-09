"use client";

import { Flex, type FlexProps } from "antd";
import { createStyles } from "antd-style";

const useStyles = createStyles(({ token }) => ({
  stack: {
    gap: token.margin,
    "& .ant-form-item": { marginBottom: 0 },
    "& > .ant-divider, & > .ant-typography, & > p": { marginBlock: 0 },
  },
}));

export type FormStackProps = Omit<FlexProps, "vertical" | "gap">;

/** The container sets the form spacing, including field groups, hints and nested rows. */
export function FormStack({ className, ...props }: FormStackProps) {
  const { styles, cx } = useStyles();
  return <Flex {...props} vertical className={cx(styles.stack, className)} />;
}
