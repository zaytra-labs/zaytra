"use client";
import { useState } from "react";
import { Badge, Button, Collapse, Descriptions, Flex, Tabs, Typography } from "antd";
import { useIntl } from "react-intl";
import { AgGridReact } from "ag-grid-react";
import {
  AllCommunityModule,
  ModuleRegistry,
  type ColDef,
  type ICellRendererParams,
} from "ag-grid-community";
import type { ApiDbosWorkflowStep } from "@/graphql/types";
import { useAgGridTheme } from "@/hooks";
import { EntityDetailModalShell, useModalStackContext } from "@/layouts/modals";
import { ErrorState } from "zaytra/admin";
import { InfoNote } from "zaytra/admin";
import { Section } from "zaytra/admin";
import { useWorkflow, useWorkflowSteps } from "../hooks/use-workflow";
import { useWorkflowModal, type WorkflowModalPayload } from "../modals";
import { CommandForm } from "../components/command-form";
import { StatusTag } from "../components/status-tag";
import { WorkflowRunChart } from "../components/workflow-run-chart";
import { useStyles } from "../components/styles";
import { messages } from "../messages";

ModuleRegistry.registerModules([AllCommunityModule]);

interface IStepDetailProps {
  step: ApiDbosWorkflowStep;
  onOpenChild: (workflowId: string) => void;
}

function StepDetail({ step, onOpenChild }: IStepDetailProps) {
  const intl = useIntl();
  const { styles } = useStyles();

  return (
    <Section title={`${step.functionId} · ${step.name}`}>
      {step.childWorkflow && (
        <Button type="link" onClick={() => onOpenChild(step.childWorkflow!.id)}>
          {step.childWorkflow.workflowId}
        </Button>
      )}
      <Collapse
        items={(["output", "error"] as const).map((key) => ({
          key,
          label: intl.formatMessage(messages[key]),
          children: <pre className={styles.json}>{JSON.stringify(step[key] ?? null, null, 2)}</pre>,
        }))}
      />
    </Section>
  );
}

export function WorkflowModal() {
  const intl = useIntl();
  const { styles } = useStyles();
  const theme = useAgGridTheme();
  const { payload } = useModalStackContext();
  const { workflowId } = payload as WorkflowModalPayload;
  const { push } = useWorkflowModal();
  const { workflow, loading, refreshing, error, refetch } = useWorkflow(workflowId);
  const isLive = Boolean(workflow && ["PENDING", "ENQUEUED", "DELAYED"].includes(workflow.status));
  const steps = useWorkflowSteps(workflowId, isLive);
  const [tab, setTab] = useState("pipeline");
  const [command, setCommand] = useState<"cancel" | "resume" | "fork" | null>(null);
  const [selectedStepId, setSelectedStepId] = useState<number | null>(null);
  const selectedStep = steps.items.find((step) => step.functionId === selectedStepId) ?? null;
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const openWorkflow = (id: string) => push({ workflowId: id });
  const columns: ColDef<ApiDbosWorkflowStep>[] = [
    { field: "functionId", headerName: intl.formatMessage(messages.step), maxWidth: 100 },
    {
      field: "name",
      headerName: intl.formatMessage(messages.name),
      flex: 1,
      minWidth: 200,
      cellRenderer: ({ data }: ICellRendererParams<ApiDbosWorkflowStep>) =>
        data && (
          <Button type="link" onClick={() => setSelectedStepId(data.functionId)}>
            {data.name}
          </Button>
        ),
    },
    ...(["startedAt", "completedAt"] as const).map((field) => ({
      field,
      headerName: intl.formatMessage(messages[field]),
      minWidth: 170,
      valueFormatter: ({ value }: { value: string }) =>
        value ? intl.formatDate(value, { timeStyle: "medium" }) : "—",
    })),
    {
      colId: "error",
      headerName: intl.formatMessage(messages.error),
      valueGetter: ({ data }) => (data?.error == null ? "—" : JSON.stringify(data.error)),
    },
  ];
  return (
    <EntityDetailModalShell
      size="full"
      title={workflow?.workflowName ?? intl.formatMessage(messages.title)}
      entity={workflow}
      loading={loading}
      error={error}
      onRetry={refetch}
    >
      {(entity) => (
        <div className={styles.modalBody}>
          {loadMoreError && (
            <ErrorState description={loadMoreError} testId="workflow-load-more-error" />
          )}
          <Section>
            <Flex vertical gap="middle">
              <Typography.Text copyable>{entity.workflowId}</Typography.Text>
              <Descriptions
                size="small"
                column={{ xs: 1, sm: 2, lg: 3 }}
                items={[
                  {
                    key: "status",
                    label: intl.formatMessage(messages.status),
                    children: <StatusTag value={entity.status} />,
                  },
                  {
                    key: "service",
                    label: intl.formatMessage(messages.service),
                    children: entity.service ?? "—",
                  },
                  {
                    key: "queue",
                    label: intl.formatMessage(messages.queueName),
                    children: entity.queueName ?? "—",
                  },
                  {
                    key: "version",
                    label: intl.formatMessage(messages.applicationVersion),
                    children: entity.applicationVersion ?? "—",
                  },
                  {
                    key: "executor",
                    label: intl.formatMessage(messages.executorId),
                    children: entity.executorId ?? "—",
                  },
                  {
                    key: "recovery",
                    label: intl.formatMessage(messages.recoveryAttempts),
                    children: entity.recoveryAttempts,
                  },
                ]}
              />
              {entity.parent && (
                <Button type="link" onClick={() => openWorkflow(entity.parent!.id)}>
                  {intl.formatMessage(messages.parent)}: {entity.parent.workflowId}
                </Button>
              )}
              {entity.forkedFrom && (
                <Button type="link" onClick={() => openWorkflow(entity.forkedFrom!.id)}>
                  {intl.formatMessage(messages.forkedFrom)}: {entity.forkedFrom.workflowId}
                </Button>
              )}
              <Flex gap="small" wrap>
                {["PENDING", "ENQUEUED"].includes(entity.status) && (
                  <Button
                    danger
                    disabled={!entity.application.controlAvailable}
                    onClick={() => setCommand("cancel")}
                  >
                    {intl.formatMessage(messages.cancel)}
                  </Button>
                )}
                {["ENQUEUED", "DELAYED", "CANCELLED", "MAX_RECOVERY_ATTEMPTS_EXCEEDED"].includes(
                  entity.status,
                ) && (
                  <Button
                    disabled={!entity.application.controlAvailable}
                    onClick={() => setCommand("resume")}
                  >
                    {intl.formatMessage(messages.resume)}
                  </Button>
                )}
                <Button
                  disabled={!entity.application.controlAvailable || !steps.items.length}
                  onClick={() => setCommand("fork")}
                >
                  {intl.formatMessage(messages.fork)}
                </Button>
              </Flex>
            </Flex>
          </Section>
          {!entity.application.controlAvailable && (
            <InfoNote>{intl.formatMessage(messages.unavailable)}</InfoNote>
          )}
          {command && (
            <CommandForm
              key={`${workflowId}:${command}`}
              kind={command}
              targetId={entity.id}
              applicationId={entity.application.id}
              steps={steps.items}
              onClose={() => setCommand(null)}
            />
          )}
          <Tabs
            activeKey={tab}
            onChange={setTab}
            items={[
              {
                key: "pipeline",
                label: (
                  <Flex align="center" gap="small">
                    {intl.formatMessage(messages.pipeline)}
                    {isLive && (
                      <Badge status="processing" text={intl.formatMessage(messages.live)} />
                    )}
                  </Flex>
                ),
              },
              { key: "steps", label: intl.formatMessage(messages.steps) },
              { key: "data", label: intl.formatMessage(messages.data) },
            ]}
          />
          {tab === "pipeline" ? (
            <>
              {steps.error && (
                <ErrorState description={steps.error.message} testId="workflow-steps-error" />
              )}
              <Typography.Text type="secondary">
                {intl.formatMessage(messages.observedSteps)}
                {refreshing ? " …" : ""}
              </Typography.Text>
              <WorkflowRunChart
                steps={steps.items}
                workflowStatus={entity.status}
                selectedStep={selectedStep}
                onSelectStep={(step) => setSelectedStepId(step.functionId)}
              />
              {selectedStep && <StepDetail step={selectedStep} onOpenChild={openWorkflow} />}
            </>
          ) : tab === "steps" ? (
            <>
              {steps.error && (
                <ErrorState description={steps.error.message} testId="workflow-steps-table-error" />
              )}
              <div className={styles.table}>
                <AgGridReact<ApiDbosWorkflowStep>
                  theme={theme}
                  rowData={steps.items}
                  columnDefs={columns}
                  defaultColDef={{ resizable: true, sortable: true }}
                  getRowId={({ data }) => String(data.functionId)}
                  onRowClicked={(event) => event.data && setSelectedStepId(event.data.functionId)}
                />
              </div>
              {steps.hasMore && (
                <Button
                  disabled={steps.loading}
                  onClick={() =>
                    void steps.loadMore().catch((cause) => setLoadMoreError(String(cause)))
                  }
                >
                  {intl.formatMessage(messages.loadMore)}
                </Button>
              )}
              {selectedStep && <StepDetail step={selectedStep} onOpenChild={openWorkflow} />}
            </>
          ) : (
            <Collapse
              defaultActiveKey={["error"]}
              items={(["input", "output", "error"] as const).map((key) => ({
                key,
                label: intl.formatMessage(messages[key]),
                children: (
                  <pre className={styles.json}>{JSON.stringify(entity[key] ?? null, null, 2)}</pre>
                ),
              }))}
            />
          )}
        </div>
      )}
    </EntityDetailModalShell>
  );
}
