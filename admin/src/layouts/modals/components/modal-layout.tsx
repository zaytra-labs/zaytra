"use client";

import { createStyles } from "antd-style";
import { createContext, ReactNode, useContext, useEffect, useId, useRef } from "react";
import { useIntl } from "react-intl";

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
  /** Body without padding and gaps: for grids and editors filling the whole area */
  bleed?: boolean;
  bodyClassName?: string;
}

const useStyles = createStyles(({ token }) => ({
  container: {
    width: "100%",
    height: "100%",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    borderRadius: 8,
    overflow: "hidden",
  },
  body: {
    background: token.colorBgLayout,
    overflowY: "auto",
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
  },
  content: {
    marginInline: "auto",
    width: "100%",
    display: "flex",
    gap: 16,
    flexDirection: "column",
    paddingBlock: 16,
    flex: "1 0 auto",
    minHeight: 0,
  },
  contentFull: {
    marginInline: "auto",
    maxWidth: "none",
    display: "flex",
    gap: 16,
    flexDirection: "column",
    flex: 1,
    minHeight: 0,
    width: "100%",
  },
  contentBleed: {
    gap: 0,
    paddingBlock: 0,
    flex: 1,
  },
  footer: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    padding: "12px 16px",
    background: token.colorBgContainer,
    borderTop: `1px solid ${token.colorBorderSecondary}`,
  },
}));

export const ModalLayout = ({
  header,
  footer,
  children,
  name,
  size = "md",
  bleed = false,
  bodyClassName,
}: IModalLayoutProps) => {
  const { styles, cx } = useStyles();
  const adminIntl = useIntl();
  const titleId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const isFull = size === "full";

  // antd renders `role="dialog"` itself and does not give it a name: link it to the header title,
  // and if the title is not text (`rawTitle`), use a generic label.
  useEffect(() => {
    const dialog = rootRef.current?.closest<HTMLElement>('[role="dialog"]');
    if (!dialog) {
      return;
    }
    if (document.getElementById(titleId)) {
      dialog.setAttribute("aria-labelledby", titleId);
    } else {
      dialog.setAttribute(
        "aria-label",
        adminIntl.formatMessage({ id: "admin.core.modalFrame.regionLabel" }),
      );
    }
    return () => {
      dialog.removeAttribute("aria-labelledby");
      dialog.removeAttribute("aria-label");
    };
  });

  return (
    <ModalLayoutContext.Provider value={{ name, titleId }}>
      <div
        ref={rootRef}
        data-testid={`${name ? `${name}-` : ""}modal`}
        className={styles.container}
      >
        {header}
        <div className={cx(styles.body, bodyClassName)}>
          <div
            className={cx(
              isFull ? styles.contentFull : styles.content,
              bleed && styles.contentBleed,
            )}
            style={isFull ? undefined : { maxWidth: MODAL_SIZE_WIDTH[size] }}
          >
            {children}
          </div>
        </div>
        {footer ? <div className={styles.footer}>{footer}</div> : null}
      </div>
    </ModalLayoutContext.Provider>
  );
};
