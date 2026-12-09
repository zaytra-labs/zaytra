"use client";

import { memo, useMemo } from "react";
import { Badge, Flex, Tag, Typography } from "antd";
import { createStyles, useTheme } from "antd-style";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { LuBan, LuCheck, LuCircleDashed, LuCircleX, LuLoaderCircle } from "react-icons/lu";
import { useIntl } from "react-intl";
import type { ApiDbosWorkflowStep } from "@/graphql/types";
import "@xyflow/react/dist/style.css";
import { messages } from "../messages";

type StepState = "completed" | "running" | "failed" | "cancelled" | "waiting";

interface WorkflowStepNodeData extends Record<string, unknown> {
  step: ApiDbosWorkflowStep | null;
  label: string;
  state: StepState;
  stateLabel: string;
  meta: string;
  selected: boolean;
  onSelect?: (step: ApiDbosWorkflowStep) => void;
}

type WorkflowStepNode = Node<WorkflowStepNodeData, "workflowStep">;

const TERMINAL_FAILURE_STATUSES = new Set(["ERROR", "MAX_RECOVERY_ATTEMPTS_EXCEEDED"]);
const ACTIVE_STATUSES = new Set(["PENDING", "ENQUEUED", "DELAYED"]);

const useStyles = createStyles(({ token }) => ({
  shell: {
    minHeight: 360,
    height: "min(48vh, 520px)",
    position: "relative",
    overflow: "hidden",
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: token.borderRadiusLG,
    background: token.colorBgLayout,
  },
  flow: {
    background: token.colorBgLayout,
    "& .react-flow__node:focus-visible": {
      outline: `2px solid ${token.colorPrimary}`,
      outlineOffset: 3,
    },
    "& .react-flow__controls": {
      background: token.colorBgContainer,
      borderColor: token.colorBorder,
      boxShadow: token.boxShadowTertiary,
    },
    "& .react-flow__controls-button": {
      background: token.colorBgContainer,
      borderColor: token.colorBorder,
      fill: token.colorText,
      "&:hover": { background: token.colorBgTextHover },
    },
    "@media (prefers-reduced-motion: reduce)": {
      "& .react-flow__edge.animated path": { animation: "none" },
      "& .workflow-step-running-icon": { animation: "none" },
    },
  },
  legend: {
    position: "absolute",
    zIndex: 4,
    top: token.marginSM,
    left: token.marginSM,
    padding: `${token.paddingXXS}px ${token.paddingSM}px`,
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: token.borderRadius,
    background: token.colorBgElevated,
    boxShadow: token.boxShadowTertiary,
  },
  node: {
    width: 230,
    minHeight: 104,
    padding: token.paddingSM,
    border: `2px solid ${token.colorBorder}`,
    borderRadius: token.borderRadiusLG,
    background: token.colorBgContainer,
    boxShadow: token.boxShadowTertiary,
    textAlign: "left",
    transition: "border-color 160ms ease, box-shadow 160ms ease",
  },
  interactiveNode: {
    cursor: "pointer",
    "&:hover": { boxShadow: token.boxShadowSecondary },
  },
  selectedNode: {
    boxShadow: `0 0 0 3px ${token.colorPrimaryBg}`,
  },
  completedNode: { borderColor: token.colorSuccessBorder },
  runningNode: { borderColor: token.colorPrimary },
  failedNode: { borderColor: token.colorError },
  cancelledNode: { borderColor: token.colorTextQuaternary },
  waitingNode: { borderColor: token.colorWarningBorder },
  nodeHeader: { width: "100%" },
  nodeIcon: { fontSize: 18, flex: "0 0 auto" },
  completedIcon: { color: token.colorSuccess },
  runningIcon: {
    color: token.colorPrimary,
    animation: "workflow-step-spin 1.2s linear infinite",
  },
  failedIcon: { color: token.colorError },
  cancelledIcon: { color: token.colorTextTertiary },
  waitingIcon: { color: token.colorWarning },
  title: {
    display: "block",
    maxWidth: 180,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  meta: {
    display: "block",
    marginTop: token.marginXS,
    fontSize: token.fontSizeSM,
  },
  handle: { width: 8, height: 8, border: 0 },
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    padding: 0,
    margin: -1,
    overflow: "hidden",
    clip: "rect(0, 0, 0, 0)",
    whiteSpace: "nowrap",
    border: 0,
  },
  "@keyframes workflow-step-spin": {
    to: { transform: "rotate(360deg)" },
  },
}));

function StepIcon({ state, className }: { state: StepState; className: string }) {
  if (state === "completed") {
    return <LuCheck className={className} />;
  }
  if (state === "running") {
    return <LuLoaderCircle className={`${className} workflow-step-running-icon`} />;
  }
  if (state === "failed") {
    return <LuCircleX className={className} />;
  }
  if (state === "cancelled") {
    return <LuBan className={className} />;
  }
  return <LuCircleDashed className={className} />;
}

const WorkflowStepNodeComponent = memo(function WorkflowStepNodeComponent({
  data,
}: NodeProps<WorkflowStepNode>) {
  const { styles, cx } = useStyles();
  const iconClass = cx(styles.nodeIcon, {
    [styles.completedIcon]: data.state === "completed",
    [styles.runningIcon]: data.state === "running",
    [styles.failedIcon]: data.state === "failed",
    [styles.cancelledIcon]: data.state === "cancelled",
    [styles.waitingIcon]: data.state === "waiting",
  });
  const nodeClass = cx(styles.node, {
    [styles.interactiveNode]: Boolean(data.step),
    [styles.selectedNode]: data.selected,
    [styles.completedNode]: data.state === "completed",
    [styles.runningNode]: data.state === "running",
    [styles.failedNode]: data.state === "failed",
    [styles.cancelledNode]: data.state === "cancelled",
    [styles.waitingNode]: data.state === "waiting",
  });

  return (
    <div
      className={nodeClass}
      onClick={() => data.step && data.onSelect?.(data.step)}
      onKeyDown={(event) => {
        if (data.step && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          data.onSelect?.(data.step);
        }
      }}
    >
      <Handle type="target" position={Position.Left} className={styles.handle} />
      <Flex vertical gap={4}>
        <Flex align="center" gap="small" className={styles.nodeHeader}>
          <StepIcon state={data.state} className={iconClass} />
          <Typography.Text strong className={styles.title} title={data.label}>
            {data.label}
          </Typography.Text>
        </Flex>
        <Tag
          bordered={false}
          color={
            data.state === "completed"
              ? "success"
              : data.state === "running"
                ? "processing"
                : data.state === "failed"
                  ? "error"
                  : data.state === "waiting"
                    ? "warning"
                    : "default"
          }
        >
          {data.stateLabel}
        </Tag>
        <Typography.Text type="secondary" className={styles.meta}>
          {data.meta}
        </Typography.Text>
      </Flex>
      <Handle type="source" position={Position.Right} className={styles.handle} />
    </div>
  );
});

const nodeTypes = { workflowStep: WorkflowStepNodeComponent } as const;

function getStepState(step: ApiDbosWorkflowStep, workflowStatus: string): StepState {
  if (step.error != null) {
    return "failed";
  }
  if (step.completedAt) {
    return "completed";
  }
  if (workflowStatus === "CANCELLED") {
    return "cancelled";
  }
  if (TERMINAL_FAILURE_STATUSES.has(workflowStatus)) {
    return "failed";
  }
  return step.startedAt ? "running" : "waiting";
}

interface WorkflowRunChartProps {
  steps: ApiDbosWorkflowStep[];
  workflowStatus: string;
  selectedStep: ApiDbosWorkflowStep | null;
  onSelectStep: (step: ApiDbosWorkflowStep) => void;
}

function WorkflowRunChartInner({
  steps,
  workflowStatus,
  selectedStep,
  onSelectStep,
}: WorkflowRunChartProps) {
  const intl = useIntl();
  const theme = useTheme();
  const { styles } = useStyles();
  const sortedSteps = useMemo(
    () => [...steps].sort((left, right) => left.functionId - right.functionId),
    [steps],
  );
  const graph = useMemo(() => {
    const nodes: WorkflowStepNode[] = sortedSteps.map((step, index) => {
      const state = getStepState(step, workflowStatus);
      const time = step.completedAt ?? step.startedAt;
      return {
        id: `step-${step.functionId}`,
        type: "workflowStep",
        position: { x: index * 300, y: 90 },
        draggable: false,
        selectable: false,
        focusable: true,
        ariaLabel: `${step.name}, ${intl.formatMessage(messages[state])}`,
        data: {
          step,
          state,
          label: `${step.functionId}. ${step.name}`,
          stateLabel: intl.formatMessage(messages[state]),
          meta: time
            ? intl.formatDate(time, { dateStyle: "medium", timeStyle: "medium" })
            : intl.formatMessage(messages.notStarted),
          selected: selectedStep?.functionId === step.functionId,
          onSelect: onSelectStep,
        },
      };
    });

    const lastStep = sortedSteps.at(-1);
    const hasOpenStep = lastStep ? getStepState(lastStep, workflowStatus) === "running" : false;
    if (ACTIVE_STATUSES.has(workflowStatus) && !hasOpenStep) {
      nodes.push({
        id: "workflow-waiting",
        type: "workflowStep",
        position: { x: sortedSteps.length * 300, y: 90 },
        draggable: false,
        selectable: false,
        focusable: true,
        ariaLabel: intl.formatMessage(messages.waitingForNextStep),
        data: {
          step: null,
          state: "waiting",
          label: intl.formatMessage(messages.workflowActive),
          stateLabel: intl.formatMessage(messages.waiting),
          meta: intl.formatMessage(messages.waitingForNextStep),
          selected: false,
        },
      });
    }

    const edges: Edge[] = nodes.slice(1).map((node, index) => {
      const targetState = node.data.state;
      const active = targetState === "running" || targetState === "waiting";
      const failed = targetState === "failed";
      const color = failed ? theme.colorError : active ? theme.colorPrimary : theme.colorSuccess;
      return {
        id: `edge-${nodes[index].id}-${node.id}`,
        source: nodes[index].id,
        target: node.id,
        animated: active,
        markerEnd: { type: MarkerType.ArrowClosed, color },
        style: { stroke: color, strokeWidth: 2 },
      };
    });

    return { nodes, edges };
  }, [intl, onSelectStep, selectedStep?.functionId, sortedSteps, theme, workflowStatus]);

  return (
    <div className={styles.shell}>
      <Flex gap="middle" wrap className={styles.legend} aria-hidden="true">
        <Badge status="success" text={intl.formatMessage(messages.completed)} />
        <Badge status="processing" text={intl.formatMessage(messages.running)} />
        <Badge status="error" text={intl.formatMessage(messages.failed)} />
        <Badge status="warning" text={intl.formatMessage(messages.waiting)} />
      </Flex>
      <ol className={styles.srOnly} aria-label={intl.formatMessage(messages.pipeline)}>
        {graph.nodes.map((node) => (
          <li key={node.id}>{node.ariaLabel}</li>
        ))}
      </ol>
      <ReactFlow<WorkflowStepNode, Edge>
        nodes={graph.nodes}
        edges={graph.edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.25, minZoom: 0.65, maxZoom: 1 }}
        minZoom={0.35}
        maxZoom={1.5}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        panOnDrag
        zoomOnScroll
        preventScrolling={false}
        proOptions={{ hideAttribution: true }}
        className={styles.flow}
      >
        <Background gap={24} size={1} color={theme.colorBorderSecondary} />
        <Controls position="bottom-right" showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

export function WorkflowRunChart(props: WorkflowRunChartProps) {
  return (
    <ReactFlowProvider>
      <WorkflowRunChartInner {...props} />
    </ReactFlowProvider>
  );
}
