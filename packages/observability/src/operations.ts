import {
  getOperationAST,
  Kind,
  type DocumentNode,
  type FragmentDefinitionNode,
  type SelectionSetNode,
} from "graphql";
import { expectedErrorCodes, isExpectedError } from "./sentry-policy.js";
import type { Outcome } from "./contracts.js";

const ROOT_TYPES = { query: "Query", mutation: "Mutation", subscription: "Subscription" } as const;

/**
 * Label a validated operation by its root schema field. Clients choose operation names freely,
 * but root fields are bounded by the schema, so the label set stays finite without a registry.
 */
export function resolveOperation(name: string | null | undefined, document: DocumentNode) {
  const ast = getOperationAST(document, name);
  if (!ast) {
    return { operation: "unknown", type: "operation" };
  }
  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const definition of document.definitions) {
    if (definition.kind === Kind.FRAGMENT_DEFINITION) {
      fragments.set(definition.name.value, definition);
    }
  }
  const fields = new Set<string>();
  const visited = new Set<string>();
  const collect = (selectionSet: SelectionSetNode) => {
    for (const selection of selectionSet.selections) {
      if (selection.kind === Kind.FIELD) {
        if (selection.name.value !== "__typename") {
          fields.add(selection.name.value);
        }
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        collect(selection.selectionSet);
      } else if (!visited.has(selection.name.value)) {
        visited.add(selection.name.value);
        const fragment = fragments.get(selection.name.value);
        if (fragment) {
          collect(fragment.selectionSet);
        }
      }
    }
  };
  collect(ast.selectionSet);
  const root = ROOT_TYPES[ast.operation];
  const [first = "__typename"] = fields;
  const field = fields.size > 1 ? "*" : first;
  return { operation: `${root}.${field}`, type: ast.operation };
}
const expected = expectedErrorCodes;
export function graphqlOutcome(result: unknown): Outcome {
  if (Array.isArray(result)) {
    const outcomes = result.map(graphqlOutcome);
    if (outcomes.includes("system_error")) {
      return "system_error";
    }
    return outcomes.includes("business_error") ? "business_error" : "success";
  }
  const errors = (result as { errors?: readonly { extensions?: { code?: unknown } }[] } | undefined)
    ?.errors;
  if (!errors?.length) {
    return "success";
  }
  return errors.every((error) => isExpectedError(error)) ? "business_error" : "system_error";
}
export function graphqlErrorCode(error: { extensions?: { code?: unknown } }): string {
  const code = String(error.extensions?.code ?? "");
  return expected.has(code) ? code : "INTERNAL_SERVER_ERROR";
}
