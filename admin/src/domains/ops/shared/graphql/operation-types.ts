import type { OpsOperator, OpsOperatorExtension } from "@/graphql/ops-types";

export interface CurrentOperatorQueryData {
  currentOperator: OpsOperator;
}

export interface OperatorExtensionsQueryData {
  operatorExtensions: OpsOperatorExtension[];
}
