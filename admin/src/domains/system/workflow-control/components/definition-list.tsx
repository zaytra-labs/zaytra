"use client";
import { useMemo } from "react";
import { useIntl } from "react-intl";
import type { ColDef } from "ag-grid-community";
import type { ApiDbosWorkflowDefinition } from "@/graphql/types";
import { DEFINITIONS_QUERY } from "../graphql/queries";
import { definitionFilters, definitionSort, definitionSearch } from "../page/page-config";
import { messages } from "../messages";
import { ConnectionGrid } from "./connection-grid";

export function DefinitionList({ applicationId }: { applicationId: string }) {
  const intl = useIntl();
  const columns = useMemo<ColDef<ApiDbosWorkflowDefinition>[]>(
    () =>
      (
        [
          "workflowName",
          "workflowClassName",
          "service",
          "applicationVersion",
          "workerGroup",
          "queueName",
        ] as const
      ).map((field) => ({ field, headerName: intl.formatMessage(messages[field]) })),
    [intl],
  );
  return (
    <ConnectionGrid
      applicationId={applicationId}
      name="definitions"
      query={DEFINITIONS_QUERY}
      config={{
        filterSchema: definitionFilters,
        sortFieldMapping: definitionSort,
        buildSearchCondition: definitionSearch,
      }}
      columns={columns}
      getConnection={(application) => application.workflowDefinitions}
      getId={(row) =>
        JSON.stringify([
          row.service,
          row.workflowClassName,
          row.workflowName,
          row.applicationVersion,
          row.workerGroup,
        ])
      }
    />
  );
}
