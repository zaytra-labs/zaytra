import type { CSSProperties, ComponentProps } from "react";

export type StackProps = ComponentProps<"div"> & {
  /** `column` stacks children vertically */
  direction?: "row" | "column";
  /** Gap between children in px */
  gap?: number;
  align?: CSSProperties["alignItems"];
  justify?: CSSProperties["justifyContent"];
  wrap?: boolean;
  /** Takes the remaining space of a flex parent */
  grow?: boolean;
};

/**
 * Flex layout through inline styles. Remote modules use it for their own layout: the shell's
 * stylesheet only contains the utility classes the shell and the SDK components use.
 */
export function Stack({
  direction = "row",
  gap = 8,
  align,
  justify,
  wrap = false,
  grow = false,
  style,
  ...props
}: StackProps) {
  return (
    <div
      data-slot="stack"
      style={{
        display: "flex",
        flexDirection: direction,
        gap,
        alignItems: align,
        justifyContent: justify,
        flexWrap: wrap ? "wrap" : undefined,
        flex: grow ? 1 : undefined,
        minWidth: grow ? 0 : undefined,
        ...style,
      }}
      {...props}
    />
  );
}
