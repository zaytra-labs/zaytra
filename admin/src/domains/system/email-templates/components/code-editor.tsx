"use client";

import { html } from "@codemirror/lang-html";
import { json } from "@codemirror/lang-json";
import CodeMirror, {
  Decoration,
  EditorState,
  EditorView,
  MatchDecorator,
  type ReactCodeMirrorProps,
  type ViewUpdate,
  ViewPlugin,
} from "@uiw/react-codemirror";
import { useMemo } from "react";

import { cn } from "zaytra/admin";

const handlebarsMatcher = new MatchDecorator({
  regexp: /\{\{\{?.+?}\}\}?/g,
  decoration: Decoration.mark({ class: "cm-handlebars-expression" }),
});

const handlebarsHighlight = ViewPlugin.fromClass(
  class {
    decorations;

    constructor(view: EditorView) {
      this.decorations = handlebarsMatcher.createDeco(view);
    }

    update(update: ViewUpdate) {
      this.decorations = handlebarsMatcher.updateDeco(update, this.decorations);
    }
  },
  {
    decorations: (instance) => instance.decorations,
  },
);

const singleLine = EditorState.transactionFilter.of((transaction) =>
  transaction.newDoc.lines > 1 ? [] : transaction,
);

const styles = {
  editor:
    "box-border relative min-h-50 overflow-hidden border border-input rounded-md [outline:2px_solid_transparent] transition-all duration-200 focus-within:border-primary focus-within:[outline:2px_solid_color-mix(in_oklab,_var(--primary)_30%,_transparent)] hover:border-input [&_>_div]:h-full",
  borderless:
    "border-0 rounded-none outline-0 focus-within:border-transparent focus-within:outline-0 hover:border-transparent",
};

export type CodeEditorLanguage = "handlebars" | "handlebars-inline" | "json";

export interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  "aria-required"?: boolean;
  ariaLabel?: string;
  bordered?: boolean;
  dataTestId?: string;
  fontSize?: number;
  height?: string;
  id?: string;
  language?: CodeEditorLanguage;
  lineNumbers?: boolean;
  minHeight?: string;
  placeholder?: string;
  readOnly?: boolean;
  singleLine?: boolean;
  theme?: "light" | "dark";
  wordWrap?: boolean;
}

export const CodeEditor = ({
  onChange,
  value,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  "aria-required": ariaRequired,
  ariaLabel,
  bordered = true,
  dataTestId,
  fontSize = 12,
  height = "100%",
  id,
  language = "handlebars",
  lineNumbers = true,
  minHeight = "200px",
  placeholder,
  readOnly = false,
  singleLine: isSingleLine = false,
  theme = "light",
  wordWrap = true,
}: CodeEditorProps) => {
  const extensions = useMemo(() => {
    const languageExtensions =
      language === "json"
        ? [json()]
        : language === "handlebars"
          ? [html(), handlebarsHighlight]
          : [handlebarsHighlight];
    const appearance = EditorView.theme(
      {
        "&": {
          height: "100%",
          color: theme === "dark" ? "#d4d4d4" : "var(--foreground)",
          backgroundColor: theme === "dark" ? "#1e1e1e" : "var(--card)",
          fontSize: `${fontSize}px`,
        },
        "&.cm-focused": {
          outline: "none",
        },
        ".cm-scroller": {
          overflow: "auto",
          fontFamily: "var(--font-mono)",
          lineHeight: "20px",
        },
        ".cm-content": {
          minHeight: isSingleLine ? "32px" : "100%",
          padding: isSingleLine ? "6px 0" : "10px 0",
          caretColor: "var(--primary)",
        },
        ".cm-line": {
          paddingInline: lineNumbers ? "6px" : "10px",
        },
        ".cm-gutters": {
          color: "color-mix(in oklab, var(--muted-foreground) 60%, transparent)",
          backgroundColor: "color-mix(in oklab, var(--muted) 60%, transparent)",
          borderRight: "1px solid var(--border)",
        },
        ".cm-activeLine, .cm-activeLineGutter": {
          backgroundColor: "transparent",
        },
        ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
          backgroundColor: "color-mix(in oklab, var(--primary) 10%, transparent) !important",
        },
        ".cm-handlebars-expression": {
          color: "var(--primary)",
          fontWeight: "600",
          backgroundColor: "color-mix(in oklab, var(--primary) 5%, transparent)",
          borderRadius: "3px",
        },
        ".cm-placeholder": {
          color: "var(--muted-foreground)",
        },
      },
      { dark: theme === "dark" },
    );
    const result = [...languageExtensions, appearance];

    if (wordWrap) {
      result.push(EditorView.lineWrapping);
    }
    if (isSingleLine) {
      result.push(singleLine);
    }
    if (ariaDescribedBy || ariaInvalid || ariaLabel || ariaRequired || id) {
      result.push(
        EditorView.contentAttributes.of({
          ...(ariaDescribedBy ? { "aria-describedby": ariaDescribedBy } : {}),
          ...(ariaInvalid ? { "aria-invalid": "true" } : {}),
          ...(ariaLabel ? { "aria-label": ariaLabel } : {}),
          ...(ariaRequired ? { "aria-required": "true" } : {}),
          ...(id ? { id } : {}),
        }),
      );
    }

    return result;
  }, [
    ariaDescribedBy,
    ariaInvalid,
    ariaLabel,
    ariaRequired,
    fontSize,
    id,
    isSingleLine,
    language,
    lineNumbers,
    theme,
    wordWrap,
  ]);

  const basicSetup: ReactCodeMirrorProps["basicSetup"] = {
    autocompletion: false,
    bracketMatching: !isSingleLine,
    closeBrackets: !isSingleLine,
    foldGutter: lineNumbers,
    highlightActiveLine: false,
    highlightActiveLineGutter: false,
    lineNumbers,
  };

  return (
    <div
      className={cn(styles.editor, !bordered && styles.borderless)}
      data-testid={dataTestId}
      style={{ height, minHeight }}
    >
      <CodeMirror
        basicSetup={basicSetup}
        editable={!readOnly}
        extensions={extensions}
        height="100%"
        onChange={onChange}
        placeholder={placeholder}
        readOnly={readOnly}
        theme="none"
        value={value}
      />
    </div>
  );
};
