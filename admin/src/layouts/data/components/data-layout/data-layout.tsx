"use client";

import { createContext, useContext, ReactNode, Children, isValidElement, useMemo } from "react";
import {
  LuArrowLeft as ArrowLeftOutlined,
  LuEllipsis as EllipsisOutlined,
  LuPlus as PlusOutlined,
} from "react-icons/lu";
import { useIntl, FormattedMessage } from "react-intl";

import {
  ActionMenu,
  Badge,
  cn,
  Title as Heading,
  Spinner,
  Button,
  type ActionMenuItem,
} from "zaytra/admin";

// ============================================================================
// Styles
// ============================================================================

const styles = {
  layout:
    "box-border flex w-full max-w-full min-w-0 flex-1 flex-col overflow-x-clip bg-background px-4 pt-2 pb-6",
  // One width for every record and settings page; lists and grids use the whole screen.
  frame: "flex min-h-0 w-full max-w-250 min-w-0 flex-1 flex-col",
  frameFullWidth: "max-w-none",
  header: "mb-4 flex min-h-9 flex-wrap items-start justify-between gap-x-4 gap-y-2",
  heading: "flex min-w-0 flex-1 basis-60 items-start gap-2",
  headingText: "flex min-w-0 flex-col gap-1",
  titleRow: "flex min-h-9 min-w-0 flex-wrap items-center gap-2",
  title: "m-0 text-2xl leading-8 tracking-tight",
  description: "m-0 text-sm text-muted-foreground",
  toolbar: "mb-4",
  toolbarSticky: "sticky top-0 z-[100] -mx-4 bg-background px-4 pt-1 pb-3",
  toolbarInner: "flex flex-wrap items-center gap-2",
  toolbarLeft: "flex flex-1 items-center gap-2",
  toolbarCenter: "flex items-center gap-2",
  toolbarRight: "flex items-center gap-2",
  content: "box-border min-h-0 min-w-0 flex-1 [&_>_*]:box-border",
  footer: "mt-4",
  footerSticky: "sticky bottom-0 z-[100] -mx-4 mt-4 -mb-6 border-t bg-background px-4 py-3",
  footerInner: "flex items-center justify-between",
  backButton: "flex-none text-muted-foreground hover:bg-accent hover:text-foreground",
};

// ============================================================================
// Context
// ============================================================================

interface IDataLayoutContext {
  loading?: boolean;
}

const DataLayoutContext = createContext<IDataLayoutContext>({});

export const useDataLayoutContext = () => useContext(DataLayoutContext);

// ============================================================================
// Compound Components
// ============================================================================

// --- Header ---

interface IHeaderProps {
  children: ReactNode;
  className?: string;
}

const Header = ({ children, className }: IHeaderProps) => {
  return <div className={cn(styles.header, className)}>{children}</div>;
};

Header.displayName = "DataLayout.Header";

// --- Header Title ---

interface ITitleProps {
  children: ReactNode;
  count?: number;
}

const Title = ({ children, count }: ITitleProps) => {
  return (
    <div className={styles.titleRow} data-testid="page-title-wrapper" data-count={count}>
      <Heading level={1} className={styles.title} data-testid="page-title">
        {children}
      </Heading>
      {count !== undefined && count > 0 ? (
        <Badge variant="secondary" className="tabular-nums">
          {count > 9999 ? "9999+" : count}
        </Badge>
      ) : null}
    </div>
  );
};

Title.displayName = "DataLayout.Title";

// --- Header Actions ---

interface IHeaderActionsProps {
  children: ReactNode;
}

const HeaderActions = ({ children }: IHeaderActionsProps) => {
  return <div className="flex min-h-9 flex-none flex-wrap items-center gap-2">{children}</div>;
};

HeaderActions.displayName = "DataLayout.HeaderActions";

// --- Toolbar ---

interface IToolbarProps {
  children?: ReactNode;
  left?: ReactNode;
  center?: ReactNode;
  right?: ReactNode;
  sticky?: boolean;
  className?: string;
}

const Toolbar = ({ children, left, center, right, sticky = true, className }: IToolbarProps) => {
  // If children provided, render as-is
  if (children) {
    return (
      <div className={cn(sticky ? styles.toolbarSticky : styles.toolbar, className)}>
        {children}
      </div>
    );
  }

  // Otherwise use slots
  return (
    <div className={cn(sticky ? styles.toolbarSticky : styles.toolbar, className)}>
      <div className={styles.toolbarInner}>
        {left && <div className={styles.toolbarLeft}>{left}</div>}
        {center && <div className={styles.toolbarCenter}>{center}</div>}
        {right && <div className={styles.toolbarRight}>{right}</div>}
      </div>
    </div>
  );
};

Toolbar.displayName = "DataLayout.Toolbar";

// --- Toolbar slots (for composition) ---

const ToolbarLeft = ({ children }: { children: ReactNode }) => {
  return <div className={styles.toolbarLeft}>{children}</div>;
};
ToolbarLeft.displayName = "DataLayout.Toolbar.Left";

const ToolbarCenter = ({ children }: { children: ReactNode }) => {
  return <div className={styles.toolbarCenter}>{children}</div>;
};
ToolbarCenter.displayName = "DataLayout.Toolbar.Center";

const ToolbarRight = ({ children }: { children: ReactNode }) => {
  return <div className={styles.toolbarRight}>{children}</div>;
};
ToolbarRight.displayName = "DataLayout.Toolbar.Right";

// --- Content ---

interface IContentProps {
  children: ReactNode;
  className?: string;
}

const Content = ({ children, className }: IContentProps) => {
  const { loading } = useDataLayoutContext();

  if (loading) {
    return (
      <div className={cn(styles.content, className)}>
        <div className="flex items-center justify-center" style={{ minHeight: 200 }}>
          <Spinner className="size-8 text-muted-foreground" />
        </div>
      </div>
    );
  }

  return <div className={cn(styles.content, className)}>{children}</div>;
};

Content.displayName = "DataLayout.Content";

// --- Footer ---

interface IFooterProps {
  children?: ReactNode;
  left?: ReactNode;
  right?: ReactNode;
  sticky?: boolean;
  className?: string;
}

const Footer = ({ children, left, right, sticky = true, className }: IFooterProps) => {
  // If children provided, render as-is
  if (children) {
    return (
      <div className={cn(sticky ? styles.footerSticky : styles.footer, className)}>{children}</div>
    );
  }

  // Otherwise use slots
  return (
    <div className={cn(sticky ? styles.footerSticky : styles.footer, className)}>
      <div className={styles.footerInner}>
        <div>{left}</div>
        <div>{right}</div>
      </div>
    </div>
  );
};

Footer.displayName = "DataLayout.Footer";

// ============================================================================
// Main Component
// ============================================================================

export interface IDataLayoutProps {
  children: ReactNode;

  // Quick props (shortcuts for simple cases)
  title?: ReactNode;
  /** Muted line over the title, for example the name of the installation */
  overline?: ReactNode;
  /** Explanation of the page under the title */
  description?: ReactNode;
  count?: number;
  actions?: DataLayoutAction[];
  extra?: ReactNode;
  toolbar?: ReactNode;
  footer?: ReactNode;
  onBack?: () => void;
  onCreate?: (() => void) | null;

  // Behavior
  loading?: boolean;
  stickyToolbar?: boolean;
  stickyFooter?: boolean;
  /** Lists and grids: the content takes the whole width of the screen */
  fullWidth?: boolean;

  // Testing
  name?: string;
  className?: string;
}

export interface DataLayoutAction {
  key: string;
  label: ReactNode;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
  testId?: string;
}

export const DataLayout = ({
  children,
  title,
  overline,
  description,
  count,
  actions,
  extra,
  toolbar,
  footer,
  onBack,
  onCreate,
  loading,
  stickyToolbar = true,
  stickyFooter = true,
  fullWidth = false,
  name,
  className,
}: IDataLayoutProps) => {
  const adminIntl = useIntl();

  const actionItems: ActionMenuItem[] = (actions ?? []).map((action) => ({
    key: action.key,
    label: action.label,
    "data-testid": action.testId,
    icon: action.icon,
    danger: action.danger,
    disabled: action.disabled,
    onClick: action.onClick,
  }));

  // Parse children to find compound components
  const slots = useMemo(() => {
    const result: {
      header: ReactNode | null;
      toolbar: ReactNode | null;
      content: ReactNode[];
      footer: ReactNode | null;
    } = {
      header: null,
      toolbar: null,
      content: [],
      footer: null,
    };

    Children.forEach(children, (child) => {
      if (!isValidElement(child)) {
        result.content.push(child);
        return;
      }

      const displayName = (child.type as { displayName?: string })?.displayName;

      switch (displayName) {
        case "DataLayout.Header":
          result.header = child;
          break;
        case "DataLayout.Toolbar":
          result.toolbar = child;
          break;
        case "DataLayout.Footer":
          result.footer = child;
          break;
        case "DataLayout.Content":
          result.content.push(child);
          break;
        default:
          result.content.push(child);
      }
    });

    return result;
  }, [children]);

  // Determine what to render for each section
  const headerNode =
    slots.header ??
    ((title || description || extra || actions?.length || onBack || onCreate) && (
      <Header>
        <div className={styles.heading}>
          {onBack ? (
            <Button
              variant="ghost"
              size="icon"
              type="button"
              className={styles.backButton}
              aria-label={adminIntl.formatMessage({
                id: "admin.core.data.dataLayout.back",
              })}
              onClick={onBack}
            >
              <ArrowLeftOutlined />
            </Button>
          ) : null}
          <div className={styles.headingText}>
            {overline ? <p className={styles.description}>{overline}</p> : null}
            {title ? <Title count={count}>{title}</Title> : null}
            {description ? <div className={styles.description}>{description}</div> : null}
          </div>
        </div>
        {(extra || actions?.length || onCreate) && (
          <HeaderActions>
            {extra}
            {actions?.length ? (
              <ActionMenu items={actionItems} align="end">
                <Button
                  variant="outline"
                  size="icon"
                  type="button"
                  aria-label={adminIntl.formatMessage({
                    id: "admin.core.data.dataLayout.actions",
                    defaultMessage: "Actions",
                  })}
                  data-testid="data-layout-actions-button"
                >
                  <EllipsisOutlined />
                </Button>
              </ActionMenu>
            ) : null}
            {onCreate ? (
              <Button
                variant="outline"
                type="button"
                onClick={onCreate}
                data-testid="data-layout-create-button"
              >
                <PlusOutlined />
                <FormattedMessage id="admin.core.data.dataLayout.new" />
              </Button>
            ) : null}
          </HeaderActions>
        )}
      </Header>
    ));

  const toolbarNode =
    slots.toolbar ?? (toolbar && <Toolbar sticky={stickyToolbar}>{toolbar}</Toolbar>);

  const footerNode = slots.footer ?? (footer && <Footer sticky={stickyFooter}>{footer}</Footer>);

  const contextValue = useMemo(() => ({ loading }), [loading]);

  return (
    <DataLayoutContext.Provider value={contextValue}>
      <div
        className={cn(styles.layout, className)}
        data-testid={name ? `${name}-layout` : "data-layout"}
      >
        <div className={cn(styles.frame, fullWidth && styles.frameFullWidth)}>
          {headerNode}
          {toolbarNode}
          <Content>{slots.content}</Content>
          {footerNode}
        </div>
      </div>
    </DataLayoutContext.Provider>
  );
};

// Attach compound components
DataLayout.Header = Header;
DataLayout.Title = Title;
DataLayout.HeaderActions = HeaderActions;
DataLayout.Toolbar = Toolbar;
DataLayout.ToolbarLeft = ToolbarLeft;
DataLayout.ToolbarCenter = ToolbarCenter;
DataLayout.ToolbarRight = ToolbarRight;
DataLayout.Content = Content;
DataLayout.Footer = Footer;
