"use client";

import { formatAdminMessage } from "@/localization";
import { useIntl } from "react-intl";

import { useEffect, useRef, useCallback, useState, memo, useId, type ReactNode } from "react";
import EditorJS, { OutputData, API } from "@editorjs/editorjs";
import { ContractParagraph, ContractHeader, ContractList } from "./contract-tools";
import { renderContent } from "./renderers";
import Delimiter from "@editorjs/delimiter";
import { createStyles } from "antd-style";
import { EditorGlobalStyles } from "./editor-global-styles";
import { EditorToolbar, EditorToolbarSkeleton } from "./editor-toolbar";
import { toolbarCommandList } from "./toolbar-commands";
import { useToolbarController } from "@zaytra/editorjs-toolbar/react";

const useStyles = createStyles(({ token }) => ({
  wrapper: {
    borderRadius: token.borderRadius,
    transition: `border-color ${token.motionDurationMid}, box-shadow ${token.motionDurationMid}`,
    backgroundColor: token.colorBgContainer,
  },
  bordered: {
    border: `1px solid ${token.colorBorder}`,
  },
  content: {
    padding: 16,
  },
}));

export interface EditorProps {
  value?: OutputData | null;
  onChange?: (data: OutputData | null) => void;
  onSavePending?: (save: Promise<void>) => void;
  placeholder?: string;
  readOnly?: boolean;
  minHeight?: number;
  autofocus?: boolean;
  /** Border around the editor in the style of input fields */
  bordered?: boolean;
  /** Slot on the right of the formatting toolbar */
  toolbarExtra?: ReactNode;
  "data-testid"?: string;
}

const EditorCore = memo(function EditorCore({
  value,
  onChange,
  onSavePending,
  placeholder: placeholderMessage = "admin.core.editor.editorCore.startWriting",
  readOnly = false,
  minHeight = 100,
  autofocus = false,
  bordered = false,
  toolbarExtra,
  "data-testid": dataTestId,
}: EditorProps) {
  const adminIntl = useIntl();
  const placeholder = formatAdminMessage(adminIntl, placeholderMessage);
  const { styles, cx } = useStyles();
  const editorRef = useRef<EditorJS | null>(null);
  const [ready, setReady] = useState<{ editor: EditorJS; holder: HTMLElement } | null>(null);
  const mutationRef = useRef<Promise<void>>(Promise.resolve());
  const saveVersionRef = useRef(0);
  const appliedSaveVersionRef = useRef(0);
  const holderId = useId().replace(/:/g, "-");
  const callbacksRef = useRef({ onChange, onSavePending });
  callbacksRef.current = { onChange, onSavePending };
  const lifecycleRef = useRef<Promise<void>>(Promise.resolve());

  const syncChange = useCallback(async (api?: API) => {
    const callbacks = callbacksRef.current;
    if (!callbacks.onChange) {
      return;
    }
    const saver = api?.saver ?? editorRef.current?.saver;
    if (!saver) {
      return;
    }

    const saveVersion = ++saveVersionRef.current;
    const save = mutationRef.current
      .then(() => saver.save())
      .then((data) => {
        if (saveVersion < appliedSaveVersionRef.current) {
          return;
        }

        appliedSaveVersionRef.current = saveVersion;
        callbacksRef.current.onChange?.(renderContent(data).json);
      });
    callbacks.onSavePending?.(save);
    await save;
  }, []);

  const handleChange = useCallback(
    (api: API) => {
      void syncChange(api);
    },
    [syncChange],
  );

  const handleToolbarMutation = useCallback(
    (mutation: Promise<void>) => {
      mutationRef.current = mutation;
      void syncChange();
    },
    [syncChange],
  );

  useEffect(() => {
    let disposed = false;
    let instance: EditorJS | null = null;
    let holder: HTMLElement | null = null;
    const handleNativeChange = () => {
      void syncChange();
    };

    // Strict Mode repeats setup/cleanup. A new instance waits for the previous one to be destroyed,
    // and a setup cancelled before starting does not create an editor in the same holder.
    const initialization = lifecycleRef.current.then(async () => {
      if (disposed) {
        return;
      }
      const editor = new EditorJS({
        holder: holderId,
        data: renderContent(value ?? null).json ?? undefined,
        placeholder,
        readOnly,
        autofocus,
        minHeight: 0,
        tools: {
          paragraph: {
            class: ContractParagraph,
            inlineToolbar: false,
          },
          header: {
            class: ContractHeader,
            config: {
              levels: [1, 2, 3, 4],
              defaultLevel: 2,
            },
            inlineToolbar: false,
          },
          list: {
            class: ContractList,
            inlineToolbar: false,
            config: {
              defaultStyle: "unordered",
              counterTypes: ["numeric"],
            },
          },
          delimiter: Delimiter,
        },
        onChange: handleChange,
      });
      instance = editor;
      editorRef.current = editor;
      await editor.isReady;
      if (disposed) {
        return;
      }
      holder = document.getElementById(holderId);
      if (!holder) {
        return;
      }
      setReady({ editor, holder });
      holder.addEventListener("input", handleNativeChange);
      holder.addEventListener("blur", handleNativeChange, true);
    });
    lifecycleRef.current = initialization.catch((error: unknown) => {
      console.error("Editor initialization failed", error);
    });

    return () => {
      disposed = true;
      setReady(null);
      holder?.removeEventListener("input", handleNativeChange);
      holder?.removeEventListener("blur", handleNativeChange, true);
      const destroy = () => {
        instance?.destroy?.();
        if (editorRef.current === instance) {
          editorRef.current = null;
        }
      };
      lifecycleRef.current = initialization.then(destroy, destroy);
    };
  }, [holderId, handleChange, syncChange]);

  const toolbar = useToolbarController({
    editor: readOnly ? null : (ready?.editor ?? null),
    holder: ready?.holder ?? null,
    commands: toolbarCommandList,
    onMutation: handleToolbarMutation,
  });

  return (
    <>
      <EditorGlobalStyles />
      <div className={cx(styles.wrapper, bordered && styles.bordered)} data-testid={dataTestId}>
        {!readOnly &&
          (toolbar ? (
            <EditorToolbar controller={toolbar} extra={toolbarExtra} />
          ) : (
            <EditorToolbarSkeleton />
          ))}
        <div className={styles.content}>
          <div id={holderId} style={{ minHeight, fontFamily: "var(--font-family-base)" }} />
        </div>
      </div>
    </>
  );
});

export default EditorCore;
