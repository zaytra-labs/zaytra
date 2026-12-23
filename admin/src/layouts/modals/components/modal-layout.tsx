"use client";

import { createContext, ReactNode, useContext } from "react";

import { cn, SectionVariantProvider } from "zaytra/admin";
import { useDialogTitle } from "./use-dialog-title";

export type ModalFrameSize = "sm" | "md" | "lg" | "full";

export const MODAL_SIZE_WIDTH: Record<Exclude<ModalFrameSize, "full">, number> = {
  sm: 480,
  md: 800,
  lg: 1100,
};

/** Frame data inherited by `ModalHeader`: `name` for the testid and the title id for aria. */
interface IModalLayoutContext {
  name?: string;
  titleId: string;
}

const ModalLayoutContext = createContext<IModalLayoutContext | null>(null);

export const useModalLayoutContext = () => useContext(ModalLayoutContext);

interface IModalLayoutProps {
  children?: ReactNode;
  /** A ready header (`ModalHeader`). The only way to pass a header. */
  header?: ReactNode;
  /** Footer slot below the modal body */
  footer?: ReactNode;
  name?: string;
  size?: ModalFrameSize;
  /** Body without the card, padding and gaps: for grids and editors filling the whole area */
  bleed?: boolean;
  bodyClassName?: string;
}

const styles = {
  container: "w-full h-full box-border flex flex-col rounded-lg overflow-hidden",
  body: "bg-muted overflow-y-auto flex-1 min-h-0 flex flex-col",
  content: "mx-auto w-full py-4",
  card: "flex flex-col gap-5 rounded-xl border border-border bg-card p-6 shadow-xs",
  contentFull: "mx-auto max-w-none flex gap-4 flex-col flex-1 min-h-0 w-full",
  contentBleed: "gap-0 py-0 flex-1 min-h-0 flex flex-col",
  footer: "flex items-center justify-end gap-2 py-3 px-4 bg-card border-t border-t-border",
};

export const ModalLayout = ({
  header,
  footer,
  children,
  name,
  size = "md",
  bleed = false,
  bodyClassName,
}: IModalLayoutProps) => {
  const { rootRef, titleId } = useDialogTitle();
  const isFull = size === "full";

  return (
    <ModalLayoutContext.Provider value={{ name, titleId }}>
      <div
        ref={rootRef}
        data-testid={`${name ? `${name}-` : ""}modal`}
        className={styles.container}
      >
        {header}
        <div className={cn(styles.body, bodyClassName)}>
          <div
            className={cn(
              isFull ? styles.contentFull : styles.content,
              bleed && styles.contentBleed,
            )}
            style={isFull ? undefined : { maxWidth: MODAL_SIZE_WIDTH[size] }}
          >
            {isFull || bleed ? (
              children
            ) : (
              <SectionVariantProvider value="group">
                <div className={styles.card}>{children}</div>
              </SectionVariantProvider>
            )}
          </div>
        </div>
        {footer ? <div className={styles.footer}>{footer}</div> : null}
      </div>
    </ModalLayoutContext.Provider>
  );
};
