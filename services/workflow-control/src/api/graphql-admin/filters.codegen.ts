import { defineGraphQLFilters, createQuery } from "@zaytra/drizzle-query";
import { pgTable, text, integer, timestamp } from "drizzle-orm/pg-core";
import { applicationRelayQuery } from "../../repositories/ApplicationRepository.js";
import { executorRelayQuery } from "../../repositories/ExecutorRepository.js";

// Query-shape tables are used only to generate the public filter grammar. Runtime reads use the
// configured DBOS schema directly and never query these table names.
const workflowDefinitionQuery = createQuery(
  pgTable("workflow_definition_filter_shape", {
    service: text("service"),
    workflowName: text("workflow_name"),
    workflowClassName: text("workflow_class_name"),
    applicationVersion: text("application_version"),
    workerGroup: text("worker_group"),
    queueName: text("queue_name"),
  }),
);
const workflowQuery = createQuery(
  pgTable("workflow_filter_shape", {
    workflowId: text("workflow_id"),
    service: text("service"),
    workflowName: text("workflow_name"),
    workflowClassName: text("workflow_class_name"),
    applicationVersion: text("application_version"),
    queueName: text("queue_name"),
    executorId: text("executor_id"),
    parentWorkflowId: text("parent_workflow_id"),
    forkedFromWorkflowId: text("forked_from_workflow_id"),
    status: text("status"),
    recoveryAttempts: integer("recovery_attempts"),
    createdAt: timestamp("created_at", { withTimezone: true }),
    sourceUpdatedAt: timestamp("source_updated_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  }),
);

export default defineGraphQLFilters([
  {
    name: "DbosApplication",
    query: applicationRelayQuery,
    options: {
      fieldTypes: {
        id: "ID",
        name: "String",
        environment: "String",
        systemSchema: "String",
        enabled: "Boolean",
        executorTimeoutSeconds: "Int",
        createdAt: "DateTime",
        updatedAt: "DateTime",
      },
      excludeFields: ["id", "databaseRef"],
    },
  },
  {
    name: "DbosWorkflowDefinition",
    query: workflowDefinitionQuery,
    options: {
      fieldTypes: {
        service: "String",
        workflowName: "String",
        workflowClassName: "String",
        applicationVersion: "String",
        workerGroup: "String",
        queueName: "String",
      },
    },
  },
  {
    name: "DbosExecutor",
    query: executorRelayQuery,
    options: {
      fieldTypes: {
        id: "ID",
        executorId: "String",
        applicationVersion: "String",
        runtime: "String",
        instance: "String",
        state: "String",
        registeredAt: "DateTime",
        lastHeartbeatAt: "DateTime",
        disconnectedAt: "DateTime",
        retiredAt: "DateTime",
      },
      excludeFields: ["id", "applicationId", "capabilities"],
    },
  },
  {
    name: "DbosWorkflow",
    query: workflowQuery,
    options: {
      fieldTypes: {
        workflowId: "String",
        service: "String",
        workflowName: "String",
        workflowClassName: "String",
        applicationVersion: "String",
        queueName: "String",
        executorId: "String",
        parentWorkflowId: "String",
        forkedFromWorkflowId: "String",
        status: "String",
        recoveryAttempts: "Int",
        createdAt: "DateTime",
        sourceUpdatedAt: "DateTime",
        completedAt: "DateTime",
      },
    },
  },
]);
