import type { TestAspect, RuntimeExecutionEvent } from "../../packages/cli/src/testing/types.js";
export type { TestAspect } from "../../packages/cli/src/testing/types.js";
import type { APIRequestContext, TestInfo } from "@playwright/test";
import type { TypedDocumentNode } from "@graphql-typed-document-node/core";
import {
  Kind,
  parse,
  type DocumentNode,
  getOperationAST,
  getDirectiveValues,
  GraphQLIncludeDirective,
  GraphQLSkipDirective,
  valueFromASTUntyped,
  type SelectionSetNode,
} from "graphql";
import { test as baseTest, expect } from "./api.js";

export interface SurfaceSuiteOptions {
  readonly service?: string;
  readonly app?: string;
  readonly surface?: string;
  readonly surfaces?: readonly string[];
  readonly workflow?: string;
  readonly workflows?: readonly string[];
  readonly schedule?: string;
  readonly schedules?: readonly string[];
  readonly title?: string;
  readonly tag?: string | string[];
}

export interface ZaytraTestOptions {
  readonly schedule?: string;
  readonly schedules?: readonly string[];
  readonly ui?: string | readonly string[];
  readonly sc?: string | readonly string[];
  readonly title: string;
  readonly aspect?: TestAspect;
  readonly aspects?: readonly TestAspect[];
  readonly surface?: string;
  readonly surfaces?: readonly string[];
  readonly workflow?: string;
  readonly workflows?: readonly string[];
  readonly tag?: string | string[];
}

export type RuntimeExecutionPayload = RuntimeExecutionEvent;

type PlaywrightAnnotation = { type: string; description?: string };

function toArray<T>(value: T | readonly T[] | undefined): T[] {
  if (value === undefined) {
    return [];
  }
  return Array.isArray(value) ? [...value] : [value as T];
}

function buildSurfaceAnnotations(options: SurfaceSuiteOptions): PlaywrightAnnotation[] {
  const annotations: PlaywrightAnnotation[] = [];
  if (options.service) {
    annotations.push({ type: "zaytra:service", description: options.service });
  }
  if (options.app) {
    annotations.push({ type: "zaytra:app", description: options.app });
  }
  for (const surface of [...toArray(options.surface), ...toArray(options.surfaces)]) {
    annotations.push({ type: "zaytra:surface", description: surface });
  }
  for (const workflow of [...toArray(options.workflow), ...toArray(options.workflows)]) {
    annotations.push({ type: "zaytra:workflow", description: workflow });
  }
  for (const schedule of [...toArray(options.schedule), ...toArray(options.schedules)]) {
    annotations.push({ type: "zaytra:schedule", description: schedule });
  }
  return annotations;
}

function suiteTitle(options: SurfaceSuiteOptions): string {
  if (options.title) {
    return options.title;
  }
  const primary =
    options.surface ??
    options.surfaces?.[0] ??
    options.workflow ??
    options.workflows?.[0] ??
    options.schedule ??
    options.schedules?.[0] ??
    options.service ??
    options.app ??
    "Surface";
  return primary;
}

/** Declares an E2E test suite bound to one or more Zaytra public surfaces or workflows. */
export function describeSurface(options: SurfaceSuiteOptions, callback: () => void): void {
  const annotation = buildSurfaceAnnotations(options);
  baseTest.describe(
    suiteTitle(options),
    {
      ...(options.tag ? { tag: options.tag } : {}),
      annotation,
    },
    callback,
  );
}

describeSurface.skip = (options: SurfaceSuiteOptions, callback: () => void): void => {
  baseTest.describe.skip(suiteTitle(options), callback);
};

describeSurface.only = (options: SurfaceSuiteOptions, callback: () => void): void => {
  const annotation = buildSurfaceAnnotations(options);
  baseTest.describe.only(
    suiteTitle(options),
    {
      ...(options.tag ? { tag: options.tag } : {}),
      annotation,
    },
    callback,
  );
};

function formatTestDeclaration(options: ZaytraTestOptions): {
  title: string;
  annotation: PlaywrightAnnotation[];
  tag?: string | string[];
} {
  const scenarios = toArray(options.sc);
  const titlePrefix = scenarios.length > 0 ? `${scenarios.join(" ")} ` : "";
  const title = `${titlePrefix}${options.title}`.trim();

  const annotation: PlaywrightAnnotation[] = [];
  for (const id of toArray(options.ui)) {
    annotation.push({ type: "zaytra:ui", description: id });
  }
  for (const id of scenarios) {
    annotation.push({ type: "zaytra:sc", description: id });
  }
  annotation.push(...buildSurfaceAnnotations(options));
  for (const aspect of [...toArray(options.aspect), ...toArray(options.aspects)]) {
    annotation.push({ type: "zaytra:aspect", description: aspect });
  }

  return {
    title,
    annotation,
    ...(options.tag ? { tag: options.tag } : {}),
  };
}

type TestBody = Parameters<typeof baseTest>[2];

/** Declares a Zaytra E2E scenario test with canonical SC-* and surface coverage metadata. */
export function zaytraTest(options: ZaytraTestOptions, body: TestBody): void {
  const decl = formatTestDeclaration(options);
  baseTest(
    decl.title,
    { annotation: decl.annotation, ...(decl.tag ? { tag: decl.tag } : {}) },
    body,
  );
}

zaytraTest.only = (options: ZaytraTestOptions, body: TestBody): void => {
  const decl = formatTestDeclaration(options);
  baseTest.only(
    decl.title,
    { annotation: decl.annotation, ...(decl.tag ? { tag: decl.tag } : {}) },
    body,
  );
};

zaytraTest.skip = (options: ZaytraTestOptions, body: TestBody): void => {
  const decl = formatTestDeclaration(options);
  baseTest.skip(decl.title, body);
};

zaytraTest.fixme = (options: ZaytraTestOptions, body: TestBody): void => {
  const decl = formatTestDeclaration(options);
  baseTest.fixme(decl.title, body);
};

/** Resolve the selected operation, including aliases and fragments at the root only. */
function rootFields(document: string | DocumentNode, operationName?: string, variables?: unknown) {
  const parsed = typeof document === "string" ? parse(document) : document;
  const operation = getOperationAST(parsed, operationName);
  if (!operation) throw new Error("Specify a unique GraphQL operationName");
  const values: Record<string, unknown> = {};
  for (const variable of operation.variableDefinitions ?? []) {
    if (variable.defaultValue)
      values[variable.variable.name.value] = valueFromASTUntyped(variable.defaultValue);
  }
  if (variables && typeof variables === "object") Object.assign(values, variables);
  const fragments = new Map(
    parsed.definitions.flatMap((def) =>
      def.kind === Kind.FRAGMENT_DEFINITION ? [[def.name.value, def.selectionSet] as const] : [],
    ),
  );
  const visited = new Set<string>();
  const root =
    operation.operation === "query"
      ? "Query"
      : operation.operation === "mutation"
        ? "Mutation"
        : "Subscription";
  const fields = new Map<string, Set<string>>();
  function walk(set: SelectionSetNode) {
    for (const selection of set.selections) {
      if (
        getDirectiveValues(GraphQLSkipDirective, selection, values)?.if === true ||
        getDirectiveValues(GraphQLIncludeDirective, selection, values)?.if === false
      )
        continue;
      if (selection.kind === Kind.INLINE_FRAGMENT) walk(selection.selectionSet);
      else if (selection.kind === Kind.FRAGMENT_SPREAD) {
        const key = selection.name.value;
        const fragment = fragments.get(key);
        if (fragment && !visited.has(key)) {
          visited.add(key);
          walk(fragment);
        }
      } else if (!selection.name.value.startsWith("__")) {
        const id = root + "." + selection.name.value;
        const keys = fields.get(id) ?? new Set<string>();
        keys.add(selection.alias?.value ?? selection.name.value);
        fields.set(id, keys);
      }
    }
  }
  walk(operation.selectionSet);
  return fields;
}

export function extractGraphqlRootOperations(
  document: string | DocumentNode,
  operationName?: string,
  variables?: unknown,
): string[] {
  return [...rootFields(document, operationName, variables).keys()].toSorted();
}

function currentTestInfo(explicit?: TestInfo): TestInfo | undefined {
  if (explicit) {
    return explicit;
  }
  try {
    return baseTest.info();
  } catch {
    return undefined;
  }
}

function attachExecution(event: RuntimeExecutionPayload, testInfo?: TestInfo): void {
  const info = currentTestInfo(testInfo);
  if (!info) {
    return;
  }
  info.annotations.push({
    type: "zaytra:execution",
    description: JSON.stringify(event),
  });
}

function extractUserErrorCodes(data: unknown, fieldName: string): string[] {
  if (!data || typeof data !== "object") {
    return [];
  }
  const payload = (data as Record<string, unknown>)[fieldName];
  if (!payload || typeof payload !== "object") {
    return [];
  }
  const userErrors = (payload as Record<string, unknown>).userErrors;
  if (!Array.isArray(userErrors)) {
    return [];
  }
  const codes = new Set<string>();
  for (const error of userErrors) {
    if (
      error &&
      typeof error === "object" &&
      typeof (error as { code?: unknown }).code === "string"
    ) {
      codes.add((error as { code: string }).code);
    }
  }
  return [...codes].toSorted();
}

function extractGraphqlErrorCodes(errors: unknown): string[] {
  if (!Array.isArray(errors)) {
    return [];
  }
  const codes = new Set<string>();
  for (const error of errors) {
    const ext =
      error && typeof error === "object"
        ? (error as { extensions?: { code?: unknown } }).extensions
        : undefined;
    if (ext && typeof ext.code === "string") {
      codes.add(ext.code);
    }
  }
  return [...codes].toSorted();
}

/** Records a GraphQL operation call for runtime coverage reporting. */
export function recordGraphqlExecution(
  input: {
    readonly surface?: "admin" | "ops";
    readonly document: string | DocumentNode | TypedDocumentNode<unknown, unknown>;
    readonly httpStatus: number;
    readonly operationName?: string;
    readonly variables?: unknown;
    readonly body?: { data?: unknown; errors?: unknown };
  },
  testInfo?: TestInfo,
): void {
  const surface = input.surface ?? "admin";
  const kind = surface === "ops" ? "graphql:ops" : "graphql:admin";
  const operations = rootFields(input.document, input.operationName, input.variables);
  for (const [op, keys] of operations) {
    const errors = Array.isArray(input.body?.errors)
      ? input.body.errors.filter(
          (error) => !Array.isArray(error?.path) || !error.path.length || keys.has(error.path[0]),
        )
      : [];
    const errorCodes = extractGraphqlErrorCodes(errors);
    const userErrorCodes = [
      ...new Set([...keys].flatMap((key) => extractUserErrorCodes(input.body?.data, key))),
    ].toSorted();
    const isError = input.httpStatus >= 400 || errors.length > 0 || userErrorCodes.length > 0;
    attachExecution(
      {
        kind,
        operation: surface === "ops" ? `ops:${op}` : op,
        status: isError ? "error" : "ok",
        httpStatus: input.httpStatus,
        ...(errorCodes.length > 0 ? { errorCodes } : {}),
        ...(userErrorCodes.length > 0 ? { userErrorCodes } : {}),
      },
      testInfo,
    );
  }
}

/** Records an HTTP endpoint call (using its OpenAPI route template) for runtime coverage reporting. */
export function recordHttpExecution(
  input: {
    readonly method: string;
    readonly route: string;
    readonly httpStatus: number;
  },
  testInfo?: TestInfo,
): void {
  attachExecution(
    {
      kind: "http",
      operation: `${input.method.toUpperCase()} ${input.route}`,
      status: input.httpStatus >= 400 ? "error" : "ok",
      httpStatus: input.httpStatus,
    },
    testInfo,
  );
}

/** Dispatch the request and record the OpenAPI template without query data or credentials. */
export async function httpRequest(
  request: APIRequestContext,
  url: string,
  route: string,
  options: NonNullable<Parameters<APIRequestContext["fetch"]>[1]> = {},
  testInfo?: TestInfo,
) {
  const path = new URL(url).pathname.split("/");
  const template = route.split("/");
  if (
    path.length !== template.length ||
    template.some((part, i) => (/^\{[^{}]+\}$/.test(part) ? !path[i] : part !== path[i]))
  )
    throw new Error("URL does not match the OpenAPI route template");
  const method = options.method ?? "GET";
  const response = await request.fetch(url, {
    ...options,
    method,
    failOnStatusCode: false,
    maxRedirects: 0,
  });
  recordHttpExecution({ method, route, httpStatus: response.status() }, testInfo);
  return response;
}

type ObservedOutcome = { readonly ok: boolean; readonly errorCode?: string };

function recordOutcome(
  kind: "workflow" | "schedule" | "app:capability",
  operation: string,
  outcome: ObservedOutcome,
  testInfo?: TestInfo,
) {
  attachExecution(
    {
      kind,
      operation,
      status: outcome.ok ? "ok" : "error",
      ...(outcome.errorCode ? { errorCodes: [outcome.errorCode] } : {}),
    },
    testInfo,
  );
}

export function recordWorkflowExecution(
  input: ObservedOutcome & { readonly workflow: string },
  testInfo?: TestInfo,
) {
  recordOutcome("workflow", input.workflow, input, testInfo);
}

export function recordScheduleExecution(
  input: ObservedOutcome & { readonly schedule: string },
  testInfo?: TestInfo,
) {
  recordOutcome("schedule", input.schedule, input, testInfo);
}

export function recordCapabilityExecution(
  input: ObservedOutcome & {
    readonly app: string;
    readonly capability: string;
    readonly operation: string;
  },
  testInfo?: TestInfo,
) {
  recordOutcome(
    "app:capability",
    "app:" + input.app + ":" + input.capability + "." + input.operation,
    input,
    testInfo,
  );
}

/** Record an observed scheduled job or capability outcome at its public boundary. */
export function recordSurfaceExecution(event: RuntimeExecutionPayload, testInfo?: TestInfo): void {
  attachExecution(event, testInfo);
}
export { expect };
