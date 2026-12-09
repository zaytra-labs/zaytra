"use client";
import { FormStack } from "@/ui-kit/form-stack";
import { useState } from "react";
import { Alert, Button, Checkbox, Flex, Input, InputNumber, Select, Typography } from "antd";
import { useIntl } from "react-intl";
import type { ApiDbosCommandPayload, ApiDbosWorkflowStep } from "@/graphql/types";
import { FormField } from "@/ui-kit/form-field";
import { Section } from "zaytra/admin";
import { useCommand } from "../hooks/use-command";
import { useApplicationQuery } from "../hooks/use-application-query";
import { VERSIONS_QUERY } from "../graphql/queries";
import { messages } from "../messages";
import { buildCommandInput } from "../mappers/command-input.mapper";

interface CommandFormProps {
  kind: "cancel" | "resume" | "fork" | "recover";
  targetId: string;
  applicationId: string;
  steps?: ApiDbosWorkflowStep[];
  onClose: () => void;
}

export function CommandForm({
  kind,
  targetId,
  applicationId,
  steps = [],
  onClose,
}: CommandFormProps) {
  const intl = useIntl();
  const command = useCommand();
  const versions = useApplicationQuery(VERSIONS_QUERY, applicationId, kind !== "fork");
  const [reason, setReason] = useState("");
  const [startStep, setStartStep] = useState<number | null>(null);
  const [version, setVersion] = useState<string>();
  const [queueName, setQueueName] = useState("");
  const [partition, setPartition] = useState("");
  const [newId, setNewId] = useState("");
  const [cancelChildren, setCancelChildren] = useState(false);
  const [result, setResult] = useState<ApiDbosCommandPayload | null>(null);
  const info = {
    fork: messages.forkInfo,
    cancel: messages.cancelInfo,
    resume: messages.resumeInfo,
    recover: messages.recoverInfo,
  }[kind];
  const fieldError = (field: string) =>
    result?.userErrors.find((error) => error.field?.includes(field))?.message;
  const hasTransportError = result?.userErrors.some(
    (error) => error.code === "EXECUTOR_REQUEST_FAILED",
  );
  const noExecutor =
    command.errorCode === "NO_HEALTHY_EXECUTOR" ||
    command.errorCode === "CONTROL_PLANE_UNAVAILABLE" ||
    result?.userErrors.some((error) => error.code === "NO_HEALTHY_EXECUTOR");
  const denied = command.errorCode === "FORBIDDEN" || command.errorCode === "UNAUTHENTICATED";
  async function submit() {
    setResult(null);
    const request = buildCommandInput(kind, targetId, {
      reason,
      startStep,
      version,
      queueName,
      partition,
      newId,
      cancelChildren,
    });
    if (!request) {
      return;
    }
    const response = await command.mutate(request);
    setResult(response.data);
  }
  return (
    <Section title={intl.formatMessage(messages[kind])} description={intl.formatMessage(info)}>
      <FormStack>
        {kind === "fork" && (
          <>
            <FormField
              label={intl.formatMessage(messages.startStep)}
              required
              error={fieldError("startStep")}
            >
              {steps.length ? (
                <Select
                  value={startStep}
                  onChange={setStartStep}
                  options={steps.map((step) => ({
                    value: step.functionId,
                    label: `${step.functionId} · ${step.name}`,
                  }))}
                />
              ) : (
                <InputNumber min={0} precision={0} value={startStep} onChange={setStartStep} />
              )}
            </FormField>
            <FormField
              label={intl.formatMessage(messages.optionalVersion)}
              error={fieldError("applicationVersion")}
            >
              <Select
                allowClear
                value={version}
                onChange={setVersion}
                options={
                  versions.application?.versions.map((item) => ({
                    value: item.name,
                    label: item.name,
                  })) ?? []
                }
              />
            </FormField>
            {versions.error && <Alert type="warning" title={versions.error.message} />}
            <FormField
              label={intl.formatMessage(messages.newWorkflowId)}
              error={fieldError("newWorkflowId")}
            >
              <Input value={newId} onChange={(event) => setNewId(event.target.value)} />
            </FormField>
            <FormField
              label={intl.formatMessage(messages.queuePartitionKey)}
              error={fieldError("queuePartitionKey")}
            >
              <Input value={partition} onChange={(event) => setPartition(event.target.value)} />
            </FormField>
          </>
        )}
        {(kind === "fork" || kind === "resume") && (
          <FormField
            label={intl.formatMessage(messages.optionalQueue)}
            error={fieldError("queueName")}
          >
            <Input value={queueName} onChange={(event) => setQueueName(event.target.value)} />
          </FormField>
        )}
        {kind === "cancel" && (
          <Checkbox
            checked={cancelChildren}
            onChange={(event) => setCancelChildren(event.target.checked)}
          >
            {intl.formatMessage(messages.cancelChildren)}
          </Checkbox>
        )}
        <FormField label={intl.formatMessage(messages.comment)} error={fieldError("reason")}>
          <Input.TextArea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={2}
          />
        </FormField>
        {(command.error || hasTransportError) && !noExecutor && !denied && (
          <Alert
            showIcon
            type="warning"
            title={intl.formatMessage(messages.transportError)}
            description={command.error?.message}
          />
        )}
        {noExecutor && (
          <Alert showIcon type="warning" title={intl.formatMessage(messages.noExecutor)} />
        )}
        {denied && <Alert showIcon type="error" title={command.error?.message} />}
        {result && !hasTransportError && !noExecutor && (
          <Alert
            showIcon
            type={result.success && !result.userErrors.length ? "success" : "error"}
            title={intl.formatMessage(
              result.success && !result.userErrors.length
                ? messages.commandSuccess
                : messages.commandFailed,
            )}
            description={result.userErrors.map((error) => error.message).join("\n") || undefined}
          />
        )}
        {result?.newWorkflowId && (
          <>
            <Typography.Text copyable>{result.newWorkflowId}</Typography.Text>
            <Typography.Text type="secondary">
              {intl.formatMessage(messages.unobservedFork)}
            </Typography.Text>
          </>
        )}
        <Flex gap="small" wrap>
          <Button
            type="primary"
            danger={kind === "cancel"}
            disabled={command.loading || (kind === "fork" && startStep === null)}
            onClick={() => void submit()}
          >
            {intl.formatMessage(messages.submit)}
          </Button>
          <Button disabled={command.loading} onClick={onClose}>
            {intl.formatMessage(messages.close)}
          </Button>
        </Flex>
      </FormStack>
    </Section>
  );
}
