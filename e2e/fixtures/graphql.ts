import type { APIRequestContext } from "@playwright/test";
import type { TypedDocumentNode } from "@graphql-typed-document-node/core";
import { print } from "graphql";
import { expect } from "./api.js";

export async function graphql<Result, Variables>(
  request: APIRequestContext,
  gateway: string,
  document: TypedDocumentNode<Result, Variables>,
  variables: Variables,
  headers: Record<string, string> = {},
): Promise<Result> {
  const response = await request.post(`${gateway}/graphql`, {
    headers,
    data: { query: print(document), variables },
  });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.errors).toBeUndefined();
  expect(body.data).toBeDefined();
  return body.data;
}
