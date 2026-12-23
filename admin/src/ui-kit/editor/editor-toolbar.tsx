"use client";

import { Fragment, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useIntl } from "react-intl";
import {
  LuAlignCenter,
  LuAlignJustify,
  LuAlignLeft,
  LuAlignRight,
  LuBold,
  LuChevronDown,
  LuCornerDownLeft,
  LuExternalLink,
  LuHeading1,
  LuHeading2,
  LuHeading3,
  LuHeading4,
  LuItalic,
  LuLink,
  LuList,
  LuListOrdered,
  LuMinus,
  LuRemoveFormatting,
  LuStrikethrough,
  LuTrash2,
  LuUnderline,
} from "react-icons/lu";
import type { IconType } from "react-icons";
import type {
  ToolbarCommand,
  ToolbarCommandState,
  ToolbarController,
  ToolbarState,
} from "@zaytra/editorjs-toolbar";
import { useToolbarState } from "@zaytra/editorjs-toolbar/react";
import { isSafeRichTextHref } from "@zaytra/rich-text";
import { toolbarCommands as commands } from "./toolbar-commands";
import {
  ActionMenu,
  cn,
  Text,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  Button,
  Skeleton,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "zaytra/admin";

/** Icon size of the toolbar buttons (body text + 2px). */
const ICON_SIZE = 16;

const styles = {
  toolbar:
    "flex flex-wrap items-center gap-x-2 py-1.5 px-2 border-b border-b-border [&_[data-slot=button][aria-pressed=true]:enabled]:bg-accent [&_[data-slot=button][aria-expanded=true]:enabled]:bg-accent",
  row: "flex-1 min-w-0 flex items-center gap-1 min-h-8 overflow-x-auto [overscroll-behavior-x:contain] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
  group: "flex items-center gap-0.5 shrink-0",
  separator: "w-px h-5 mx-1 shrink-0 bg-border",
  arrowButton: "w-auto min-w-0 px-1",
  extra: "flex items-center shrink-0 ms-auto",
  error: "basis-full",
  linkForm: "w-75 max-w-[calc(100vw_-_64px)]",
};

const messages = {
  label: "admin.core.editor.toolbar.label",
  blockType: "admin.core.editor.toolbar.blockType",
  alignment: "admin.core.editor.toolbar.alignment",
  paragraph: "admin.core.editor.toolbar.paragraph",
  h1: "admin.core.editor.toolbar.h1",
  h2: "admin.core.editor.toolbar.h2",
  h3: "admin.core.editor.toolbar.h3",
  h4: "admin.core.editor.toolbar.h4",
  unordered: "admin.core.editor.toolbar.unordered",
  ordered: "admin.core.editor.toolbar.ordered",
  bold: "admin.core.editor.toolbar.bold",
  italic: "admin.core.editor.toolbar.italic",
  strikethrough: "admin.core.editor.toolbar.strikethrough",
  underline: "admin.core.editor.toolbar.underline",
  clearFormatting: "admin.core.editor.toolbar.clearFormatting",
  link: "admin.core.editor.toolbar.link",
  unlink: "admin.core.editor.toolbar.unlink",
  linkAddress: "admin.core.editor.toolbar.linkAddress",
  linkPlaceholder: "admin.core.editor.toolbar.linkPlaceholder",
  openLink: "admin.core.editor.toolbar.openLink",
  apply: "admin.core.editor.toolbar.apply",
  invalidLink: "admin.core.editor.toolbar.invalidLink",
  divider: "admin.core.editor.toolbar.divider",
  actionFailed: "admin.core.editor.toolbar.actionFailed",
  left: "admin.core.editor.toolbar.alignLeft",
  center: "admin.core.editor.toolbar.alignCenter",
  right: "admin.core.editor.toolbar.alignRight",
  justify: "admin.core.editor.toolbar.alignJustify",
} as const;

type MessageKey = keyof typeof messages;
type CommandKey = keyof typeof commands & MessageKey;
/** Commands without an argument; the link is started from LinkControl. */
type ActionKey = Exclude<CommandKey, "link">;

const icons: Partial<Record<CommandKey, IconType>> = {
  h1: LuHeading1,
  h2: LuHeading2,
  h3: LuHeading3,
  h4: LuHeading4,
  unordered: LuList,
  ordered: LuListOrdered,
  bold: LuBold,
  italic: LuItalic,
  strikethrough: LuStrikethrough,
  underline: LuUnderline,
  clearFormatting: LuRemoveFormatting,
  left: LuAlignLeft,
  center: LuAlignCenter,
  right: LuAlignRight,
  justify: LuAlignJustify,
  divider: LuMinus,
};

const DISABLED: ToolbarCommandState = { enabled: false, active: false, value: null };

/** Pressing the button must not take focus and selection away from the editor. */
const keepSelection = (event: MouseEvent) => event.preventDefault();

interface SplitGroup {
  menu: "blockType" | "alignment";
  /** Menu options; null is a divider. */
  options: (ActionKey | null)[];
  /** Options shown on the toggle when they are active. */
  variants: ActionKey[];
  /** Toggle action when no option is active. */
  fallback: ActionKey;
  /** Toggle action for cancelling the active option. */
  reset: ActionKey;
}

const groups = {
  headings: {
    menu: "blockType",
    options: ["h1", "h2", "h3", null, "paragraph"],
    variants: ["h1", "h2", "h3", "h4"],
    fallback: "h1",
    reset: "paragraph",
  },
  lists: {
    menu: "blockType",
    options: ["unordered", "ordered"],
    variants: ["unordered", "ordered"],
    fallback: "unordered",
    reset: "paragraph",
  },
  alignment: {
    menu: "alignment",
    options: ["left", "center", "right", "justify"],
    variants: ["center", "right", "justify"],
    fallback: "center",
    reset: "left",
  },
} satisfies Record<string, SplitGroup>;

// Toolbar button widths by group: a split button is the toggle plus the menu arrow.
const SPLIT_WIDTH = 56;
const BUTTON_WIDTH = 32;
const SKELETON_GROUPS = [
  [SPLIT_WIDTH, SPLIT_WIDTH],
  [BUTTON_WIDTH, BUTTON_WIDTH, BUTTON_WIDTH, BUTTON_WIDTH, BUTTON_WIDTH],
  [SPLIT_WIDTH, BUTTON_WIDTH, BUTTON_WIDTH],
];

/** Placeholder toolbar of the same height while Editor.js initializes. */
export function EditorToolbarSkeleton() {
  return (
    <div className={styles.toolbar} aria-hidden="true">
      <div className={styles.row}>
        {SKELETON_GROUPS.map((widths, group) => (
          <Fragment key={group}>
            {group > 0 && <span className={styles.separator} aria-hidden="true" />}
            <div className={styles.group}>
              {widths.map((width, index) => (
                <Skeleton className="h-8 bg-muted/60" style={{ width }} key={index} />
              ))}
            </div>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

interface EditorToolbarProps {
  controller: ToolbarController;
  /** Slot to the right of the formatting commands (AI assistant, etc.) */
  extra?: ReactNode;
}

export function EditorToolbar({ controller, extra }: EditorToolbarProps) {
  const intl = useIntl();
  const state = useToolbarState(controller);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const message = (key: MessageKey) => intl.formatMessage({ id: messages[key] });
  const status = (key: CommandKey) => state.commands[commands[key].id] ?? DISABLED;
  const icon = (key: CommandKey, size = ICON_SIZE) => {
    const Icon = icons[key];
    return Icon ? <Icon size={size} /> : undefined;
  };
  const run = (key: ActionKey) => void controller.run(commands[key]);

  useEffect(() => {
    const toolbar = toolbarRef.current;
    return toolbar ? controller.addSurface(toolbar) : undefined;
  }, [controller]);

  const split = (group: SplitGroup) => {
    const current = group.variants.find((key) => status(key).active);
    const action = current ? group.reset : group.fallback;
    const shown = current ?? group.fallback;
    return (
      <SplitControl
        controller={controller}
        label={message(shown)}
        menuLabel={message(group.menu)}
        icon={icon(shown, group === groups.headings ? ICON_SIZE + 2 : undefined)}
        arrowIcon={<LuChevronDown size={ICON_SIZE} />}
        arrowClassName={styles.arrowButton}
        active={current !== undefined}
        enabled={status(action).enabled}
        menuEnabled={group.options.some((key) => key !== null && status(key).enabled)}
        onToggle={() => run(action)}
        options={group.options.map((key, index) =>
          key === null
            ? { type: "divider" as const, key: `divider-${index}` }
            : {
                key,
                label: message(key),
                icon: icon(key),
                disabled: !status(key).enabled,
              },
        )}
        selectedKeys={group.options.filter(
          (key): key is ActionKey => key !== null && status(key).active,
        )}
        onSelect={(key) => run(key as ActionKey)}
      />
    );
  };

  const button = (key: ActionKey, toggle: boolean) => (
    <ToolbarButton
      key={key}
      label={message(key)}
      icon={icon(key)}
      enabled={status(key).enabled}
      pressed={toggle ? status(key).active : undefined}
      onClick={() => run(key)}
    />
  );

  return (
    <div ref={toolbarRef} className={styles.toolbar}>
      <div className={styles.row} role="toolbar" aria-label={message("label")}>
        <div className={styles.group}>
          {split(groups.headings)}
          {split(groups.lists)}
        </div>
        <span className={styles.separator} aria-hidden="true" />
        <div className={styles.group}>
          {(["bold", "italic", "strikethrough", "underline"] as const).map((key) =>
            button(key, true),
          )}
          <LinkControl
            controller={controller}
            state={state}
            command={commands.link}
            iconSize={ICON_SIZE}
            className={styles.linkForm}
            separatorClassName={styles.separator}
            message={message}
          />
        </div>
        <span className={styles.separator} aria-hidden="true" />
        <div className={styles.group}>
          {split(groups.alignment)}
          {button("clearFormatting", false)}
          {button("divider", false)}
        </div>
      </div>
      {extra && <div className={styles.extra}>{extra}</div>}
      {state.error !== null && (
        <Text tone="danger" className={styles.error} role="alert">
          {message("actionFailed")}
        </Text>
      )}
    </div>
  );
}

interface ToolbarButtonProps {
  label: string;
  icon: ReactNode;
  enabled: boolean;
  /** Toggle button state; passed to aria-pressed. */
  pressed?: boolean;
  onClick(): void;
}

function ToolbarButton({ label, icon, enabled, pressed, onClick }: ToolbarButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          type="button"
          aria-label={label}
          aria-pressed={pressed}
          disabled={!enabled}
          onMouseDown={keepSelection}
          onClick={onClick}
        >
          {icon}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Holds the editor selection while a popup outside the toolbar is open. */
function useSelectionHold(controller: ToolbarController) {
  const releaseRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      releaseRef.current?.();
      releaseRef.current = null;
    },
    [controller],
  );
  return (hold: boolean) => {
    if (hold && !releaseRef.current) {
      releaseRef.current = controller.hold();
    }
    if (!hold) {
      releaseRef.current?.();
      releaseRef.current = null;
    }
  };
}

interface SplitControlProps {
  controller: ToolbarController;
  label: string;
  menuLabel: string;
  icon: ReactNode;
  arrowIcon: ReactNode;
  arrowClassName: string;
  active: boolean;
  enabled: boolean;
  menuEnabled: boolean;
  onToggle(): void;
  options: (
    | { type: "divider"; key: string }
    | { type?: "item"; key: string; label: string; icon: ReactNode; disabled: boolean }
  )[];
  selectedKeys: string[];
  onSelect(key: string): void;
}

function SplitControl({
  controller,
  label,
  menuLabel,
  icon,
  arrowIcon,
  arrowClassName,
  active,
  enabled,
  menuEnabled,
  onToggle,
  options,
  selectedKeys,
  onSelect,
}: SplitControlProps) {
  const [open, setOpen] = useState(false);
  const hold = useSelectionHold(controller);
  const toggleMenu = (next: boolean) => {
    hold(next);
    setOpen(next);
  };

  return (
    <div className="flex items-center">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            className="rounded-r-none"
            aria-label={label}
            aria-pressed={active}
            disabled={!enabled}
            onMouseDown={keepSelection}
            onClick={onToggle}
          >
            {icon}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <ActionMenu
        open={open && menuEnabled}
        onOpenChange={toggleMenu}
        items={options.map((option) =>
          option.type === "divider"
            ? option
            : {
                ...option,
                className: selectedKeys.includes(option.key) ? "bg-accent font-medium" : undefined,
              },
        )}
        onClick={({ key }) => {
          // The command captures the held selection synchronously, before the hold is released.
          onSelect(key);
          toggleMenu(false);
        }}
      >
        <Button
          variant="ghost"
          size="icon-sm"
          type="button"
          className={cn(arrowClassName, "rounded-l-none")}
          aria-label={menuLabel}
          aria-haspopup="menu"
          aria-expanded={open && menuEnabled}
          disabled={!menuEnabled}
          onMouseDown={keepSelection}
        >
          {arrowIcon}
        </Button>
      </ActionMenu>
    </div>
  );
}

interface LinkControlProps {
  controller: ToolbarController;
  state: ToolbarState;
  command: ToolbarCommand<string | null>;
  iconSize: number;
  className: string;
  separatorClassName: string;
  message(key: MessageKey): string;
}

function LinkControl({
  controller,
  state,
  command,
  iconSize,
  className,
  separatorClassName,
  message,
}: LinkControlProps) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [href, setHref] = useState("");
  const [invalid, setInvalid] = useState(false);
  const hold = useSelectionHold(controller);
  const link = state.commands[command.id] ?? DISABLED;
  const address = href.trim();

  const show = () => {
    setHref(link.value ?? "");
    setEditing(link.active);
    setInvalid(false);
    hold(true);
    setOpen(true);
  };

  const hide = () => {
    hold(false);
    setOpen(false);
  };

  // controller.run() captures the held selection synchronously, so the hold is released after the call.
  const submit = (value: string | null) => {
    void controller.run(command, value);
    hide();
  };

  const apply = () => {
    if (!address) {
      if (editing) {
        submit(null);
      }
      return;
    }
    if (!isSafeRichTextHref(address)) {
      setInvalid(true);
      return;
    }
    submit(address);
  };

  const visit = () => {
    if (!isSafeRichTextHref(address)) {
      setInvalid(true);
      return;
    }
    window.open(address, "_blank", "noopener,noreferrer");
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          hide();
        }
      }}
    >
      <PopoverTrigger asChild>
        {/* A Tooltip inside a Popover conflicts with its trigger, so the hint is set via title. */}
        <Button
          variant="ghost"
          size="icon-sm"
          type="button"
          title={message("link")}
          aria-label={message("link")}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-pressed={link.active}
          disabled={!link.enabled}
          onMouseDown={keepSelection}
          onClick={() => (open ? hide() : show())}
        >
          <LuLink size={iconSize} />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="bottom" className="w-auto rounded-xl p-1">
        <div className={className}>
          <div className="flex gap-0.5 items-center">
            <Input
              className="border-0 shadow-none focus-visible:ring-0"
              aria-invalid={invalid || undefined}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  apply();
                }
              }}
              type="url"
              autoFocus
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              aria-label={message("linkAddress")}
              placeholder={message("linkPlaceholder")}
              value={href}
              onChange={(event) => {
                setHref(event.target.value);
                setInvalid(false);
              }}
            />
            <ToolbarButton
              label={message("apply")}
              icon={<LuCornerDownLeft size={iconSize} />}
              enabled={!state.busy && (address !== "" || editing)}
              onClick={apply}
            />
            <span className={separatorClassName} aria-hidden="true" />
            <ToolbarButton
              label={message("openLink")}
              icon={<LuExternalLink size={iconSize} />}
              enabled={address !== ""}
              onClick={visit}
            />
            <ToolbarButton
              label={message("unlink")}
              icon={<LuTrash2 size={iconSize} />}
              enabled={!state.busy && editing}
              onClick={() => submit(null)}
            />
          </div>
          {invalid && (
            <Text tone="danger" role="alert">
              {message("invalidLink")}
            </Text>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
