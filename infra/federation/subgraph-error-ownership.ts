import type { ExecutionResult, GraphQLError } from "graphql";

// A symbol survives GraphQL error relocation/extension copying but never enters JSON.
// Ownership is assigned at the trusted subgraph executor, never from a client header.
const subgraphOwner = Symbol("subgraph-error-owner");
export function markSubgraphErrors(result: ExecutionResult): void {
  for (const error of result.errors ?? []) {
    // The HTTP executor supplies an original error / request metadata for failures
    // it creates locally (network, timeout, invalid JSON or response shape).
    if (error.originalError || error.extensions?.request || error.extensions?.response) {
      continue;
    }
    Object.defineProperty(error.extensions, subgraphOwner, { value: true, enumerable: true });
  }
}
export function isSubgraphOwnedError(error: unknown): boolean {
  const visited = new Set<unknown>();
  while (error && typeof error === "object" && !visited.has(error)) {
    visited.add(error);
    const current = error as GraphQLError;
    if ((current.extensions as Record<symbol, unknown> | undefined)?.[subgraphOwner]) {
      return true;
    }
    error = current.originalError;
  }
  return false;
}
