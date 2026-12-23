import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot as SlotPrimitive } from "radix-ui";

import { cn } from "./utils";

const textVariants = cva("", {
  variants: {
    tone: {
      default: "",
      secondary: "text-muted-foreground",
      success: "text-success",
      warning: "text-warning-emphasis",
      danger: "text-destructive",
      disabled: "cursor-not-allowed text-muted-foreground/60",
    },
    strong: { true: "font-semibold", false: "" },
    truncate: { true: "block truncate", false: "" },
    code: {
      true: "rounded-sm bg-muted px-1.5 py-0.5 font-mono text-xs",
      false: "",
    },
  },
  defaultVariants: { tone: "default", strong: false, truncate: false, code: false },
});

type TextProps = ComponentProps<"span"> & VariantProps<typeof textVariants> & { asChild?: boolean };

/** Inline text with a semantic tone: secondary, success, warning, danger or disabled. */
function Text({ className, tone, strong, truncate, code, asChild = false, ...props }: TextProps) {
  const Comp = asChild ? SlotPrimitive.Slot : "span";
  return (
    <Comp
      data-slot="text"
      className={cn(textVariants({ tone, strong, truncate, code }), className)}
      {...props}
    />
  );
}

const titleSizes = {
  1: "text-[38px] leading-[1.21]",
  2: "text-[30px] leading-[1.27]",
  3: "text-2xl leading-[1.33]",
  4: "text-xl leading-[1.4]",
  5: "text-base leading-normal",
} as const;

type TitleLevel = keyof typeof titleSizes;

type TitleProps = ComponentProps<"h1"> & {
  level?: TitleLevel;
  truncate?: boolean;
};

/** Section heading: `level` 1-5 renders `h1`-`h5` on the heading scale. */
function Title({ className, level = 1, truncate = false, ...props }: TitleProps) {
  const Comp = `h${level}` as const;
  return (
    <Comp
      data-slot="title"
      className={cn(
        "mb-[0.5em] font-heading font-bold text-foreground",
        titleSizes[level],
        truncate && "truncate",
        className,
      )}
      {...props}
    />
  );
}

type ParagraphProps = ComponentProps<"p"> & {
  tone?: VariantProps<typeof textVariants>["tone"];
  /** Clamps the paragraph to the number of lines */
  lines?: 1 | 2 | 3 | 4 | 5 | 6;
};

const lineClamp = {
  1: "line-clamp-1",
  2: "line-clamp-2",
  3: "line-clamp-3",
  4: "line-clamp-4",
  5: "line-clamp-5",
  6: "line-clamp-6",
} as const;

function Paragraph({ className, tone, lines, ...props }: ParagraphProps) {
  return (
    <p
      data-slot="paragraph"
      className={cn(
        "mb-[1em] last:mb-0",
        textVariants({ tone }),
        lines ? lineClamp[lines] : null,
        className,
      )}
      {...props}
    />
  );
}

export {
  Text,
  Title,
  Paragraph,
  textVariants,
  type TextProps,
  type TitleProps,
  type TitleLevel,
  type ParagraphProps,
};
