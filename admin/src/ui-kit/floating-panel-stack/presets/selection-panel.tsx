"use client";

import { LuX } from "react-icons/lu";
import { useIntl } from "react-intl";
import { PanelBase } from "../components";
import type { ActionConfig } from "../core/types";
import { Text, Button, Tooltip, TooltipTrigger, TooltipContent } from "zaytra/admin";

// ============================================================================
// Styles
// ============================================================================

const styles = {
  label: "whitespace-nowrap text-muted-foreground",
};

// ============================================================================
// Component
// ============================================================================

export interface SelectionPanelProps {
  /** Number of selected items */
  count: number;
  /** Actions to display */
  actions: ActionConfig[];
  /** Clear selection and exit selection mode */
  onDeselectAll: () => void;
  /** Panel width */
  width?: number | string;
  /** Custom class name */
  className?: string;
}

export function SelectionPanel({
  count,
  actions,
  onDeselectAll,
  width,
  className,
}: SelectionPanelProps) {
  const intl = useIntl();
  const cancelSelectionLabel = intl.formatMessage({
    id: "admin.core.selectionPanel.cancelSelection",
    defaultMessage: "Cancel selection",
  });

  const label = intl.formatMessage(
    {
      id: "admin.core.selectionPanel.selected",
      defaultMessage: "{count, plural, one {# item selected} other {# items selected}}",
    },
    { count },
  );

  return (
    <PanelBase width={width} className={className}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label={cancelSelectionLabel}
            onClick={onDeselectAll}
          >
            <LuX />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{cancelSelectionLabel}</TooltipContent>
      </Tooltip>
      <Text className={styles.label} role="status">
        {label}
      </Text>
      <div className="flex gap-2 items-center">
        {actions.map((action) => {
          const isDisabled = action.disabled || (action.count !== undefined && action.count === 0);

          const button = (
            <Button
              variant={action.danger ? "destructive" : "outline"}
              type="button"
              data-danger={action.danger || undefined}
              key={action.key}
              loading={action.loading}
              disabled={isDisabled}
              onClick={action.onClick}
              data-testid={`selection-panel-action-${action.key}`}
            >
              {action.loading ? null : action.icon}
              <span>
                {action.label}
                {action.count !== undefined && action.count > 0 ? ` (${action.count})` : null}
              </span>
            </Button>
          );

          if (action.tooltip || action.count === 0) {
            return (
              <Tooltip key={action.key}>
                <TooltipTrigger asChild>
                  <span className="inline-flex">{button}</span>
                </TooltipTrigger>
                <TooltipContent>
                  {action.tooltip ||
                    intl.formatMessage({
                      id: "admin.core.selectionPanel.noMatchingItems",
                      defaultMessage: "No items match this action",
                    })}
                </TooltipContent>
              </Tooltip>
            );
          }

          return button;
        })}
      </div>
    </PanelBase>
  );
}
