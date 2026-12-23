import type { APIRequestContext, TestInfo } from "@playwright/test";
import type { TypedDocumentNode } from "@graphql-typed-document-node/core";
import { print, type GraphQLFormattedError } from "graphql";
import { expect } from "./api.js";
import { recordGraphqlExecution } from "./testing.js";

export interface GraphqlCallOptions {
  readonly surface?: "admin" | "ops";
  readonly testInfo?: TestInfo;
  readonly operationName?: string;
}

/** Preserve the complete envelope for transport and GraphQL error assertions. */
export async function graphqlResponse<Result, Variables>(
  request: APIRequestContext,
  gateway: string,
  document: TypedDocumentNode<Result, Variables> | string,
  variables: Variables,
  headers: Record<string, string> = {},
  options: GraphqlCallOptions = {},
) {
  const endpoint = options.surface === "ops" ? "/internal/ops/graphql" : "/graphql";
  const response = await request.post(gateway + endpoint, {
    failOnStatusCode: false,
    maxRedirects: 0,
    headers,
    data: {
      query: typeof document === "string" ? document : print(document),
      variables,
      operationName: options.operationName,
    },
  });
  const status = response.status();
  let body: { data?: Result | null; errors?: readonly GraphQLFormattedError[] } | undefined;
  try {
    body = (await response.json()) as typeof body;
  } catch {
    body = undefined;
  }
  recordGraphqlExecution(
    {
      surface: options.surface ?? "admin",
      document,
      variables,
      operationName: options.operationName,
      httpStatus: status,
      body,
    },
    options.testInfo,
  );
  return { status, body, response };
}

export async function graphql<Result, Variables>(
  request: APIRequestContext,
  gateway: string,
  document: TypedDocumentNode<Result, Variables>,
  variables: Variables,
  headers: Record<string, string> = {},
  options: GraphqlCallOptions = {},
): Promise<Result> {
  const { status, body } = await graphqlResponse(
    request,
    gateway,
    document,
    variables,
    headers,
    options,
  );
  expect(status).toBe(200);
  expect(body?.errors).toBeUndefined();
  expect(body?.data).toBeDefined();
  expect(body?.data).not.toBeNull();
  return body!.data!;
}

export function opsGraphql<Result, Variables>(
  request: APIRequestContext,
  serviceOrigin: string,
  document: TypedDocumentNode<Result, Variables>,
  variables: Variables,
  headers: Record<string, string> = {},
  options: Omit<GraphqlCallOptions, "surface"> = {},
) {
  return graphql(request, serviceOrigin, document, variables, headers, {
    ...options,
    surface: "ops",
  });
}
