import {
  readOpsRoutes,
  type OpsAuthConfig,
  type OpsRoutes,
} from "@zaytra/service-config/admin-shell";
import {
  Kind,
  parse,
  print,
  visit,
  type DocumentNode,
  type FragmentDefinitionNode,
  type OperationDefinitionNode,
} from "graphql";
import { z } from "zod";

/** Request headers that name the tenant an operation is about. Only Billing Ops roots need one. */
export const OPS_ORGANIZATION_HEADER = "x-zaytra-ops-organization";
export const OPS_PROJECT_HEADER = "x-zaytra-ops-project";

const maxBody = 16384;
const operation = z
  .object({
    query: z.string().min(1).max(8192),
    variables: z.record(z.string(), z.unknown()).optional(),
    operationName: z.string().max(128).optional(),
    // Apollo may describe itself here. Extensions never reach IAM or the owning service.
    extensions: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
const signed = z.object({
  token: z.string().min(1).max(12000),
  body: z.record(z.string(), z.unknown()),
});

class Rejection extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly execution?: "rejected",
  ) {
    super(code);
  }
}

function reply(body: unknown, status: number, execution?: "rejected") {
  const response = Response.json(body, { status });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Content-Type-Options", "nosniff");
  if (execution) {
    response.headers.set("x-zaytra-execution", execution);
  }
  return response;
}

let cachedRoutes: { file: string; routes: OpsRoutes } | undefined;

/** The route manifest is a build output; a rebuilt schema needs a restart like the supergraph. */
export function loadOpsRoutes(file: string): OpsRoutes {
  if (cachedRoutes?.file !== file) {
    cachedRoutes = { file, routes: readOpsRoutes(file) };
  }
  return cachedRoutes.routes;
}

async function readJson(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) {
    throw new Rejection(400, "INVALID_REQUEST");
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > maxBody) {
      await reader.cancel();
      throw new Rejection(413, "INVALID_REQUEST");
    }
    parts.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown;
  } catch {
    throw new Rejection(400, "INVALID_REQUEST");
  }
}

/**
 * One operation with one root field, so a single owning service and a single signed context cover
 * the whole request. Fragments may describe the selection below the root, as the Admin GraphQL layer
 * shares them; they are inlined before forwarding. The root itself must be a plain, unaliased field.
 * Introspection is refused.
 */
export function rootOf(document: DocumentNode, operationName?: string) {
  const operations = document.definitions.filter(
    (definition): definition is OperationDefinitionNode =>
      definition.kind === Kind.OPERATION_DEFINITION,
  );
  const [definition] = operations;
  if (
    operations.length !== 1 ||
    !definition ||
    document.definitions.some(
      (item) => item.kind !== Kind.OPERATION_DEFINITION && item.kind !== Kind.FRAGMENT_DEFINITION,
    ) ||
    definition.operation === "subscription" ||
    definition.directives?.length ||
    (operationName !== undefined && definition.name?.value !== operationName)
  ) {
    return null;
  }
  const [field, ...others] = definition.selectionSet.selections;
  if (
    others.length ||
    field?.kind !== Kind.FIELD ||
    field.alias ||
    field.directives?.length ||
    field.name.value.startsWith("__")
  ) {
    return null;
  }
  return (definition.operation === "query" ? "Query." : "Mutation.") + field.name.value;
}

/** Services accept a document of one definition and at most this many tokens. */
const SERVICE_MAX_TOKENS = 1500;

/**
 * The operation with every fragment spread replaced by an inline fragment, since an owning service
 * accepts exactly one definition. `null` when a spread names no fragment or fragments form a cycle.
 */
export function inlineFragments(document: DocumentNode): OperationDefinitionNode | null {
  const fragments = new Map<string, FragmentDefinitionNode>();
  let operation: OperationDefinitionNode | undefined;
  for (const definition of document.definitions) {
    if (definition.kind === Kind.FRAGMENT_DEFINITION) {
      if (fragments.has(definition.name.value)) {
        return null;
      }
      fragments.set(definition.name.value, definition);
    } else if (definition.kind === Kind.OPERATION_DEFINITION) {
      operation = definition;
    }
  }
  if (!operation) {
    return null;
  }
  let valid = true;
  const expand = <T extends OperationDefinitionNode | FragmentDefinitionNode>(
    node: T,
    path: readonly string[],
  ): T =>
    visit(node, {
      FragmentSpread(spread) {
        const name = spread.name.value;
        const fragment = fragments.get(name);
        if (!fragment || path.includes(name)) {
          valid = false;
          return null;
        }
        const body = expand(fragment, [...path, name]);
        return {
          kind: Kind.INLINE_FRAGMENT,
          typeCondition: fragment.typeCondition,
          directives: [...(spread.directives ?? []), ...(fragment.directives ?? [])],
          selectionSet: body.selectionSet,
        };
      },
    });
  const result = expand(operation, []);
  return valid ? result : null;
}

function target(headers: Headers) {
  const organizationId = headers.get(OPS_ORGANIZATION_HEADER);
  const projectId = headers.get(OPS_PROJECT_HEADER);
  if (!organizationId) {
    if (projectId) {
      throw new Rejection(400, "INVALID_REQUEST");
    }
    return undefined;
  }
  if (
    organizationId.length > 512 ||
    (projectId !== null && !z.uuid().safeParse(projectId).success)
  ) {
    throw new Rejection(400, "INVALID_REQUEST");
  }
  return projectId ? { organizationId, projectId } : { organizationId };
}

async function signContext(
  config: OpsAuthConfig,
  bearer: string,
  service: string,
  body: object,
  scope: ReturnType<typeof target>,
) {
  const response = await fetch(config.internalUrl + "/internal/ops/context", {
    method: "POST",
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: {
      authorization: "Bearer " + bearer,
      "content-type": "application/json",
      "x-ops-gateway": config.gatewayToken,
    },
    body: JSON.stringify({ service, body, ...(scope ? { target: scope } : {}) }),
  }).catch(() => {
    throw new Rejection(503, "AUTH_UNAVAILABLE");
  });
  if (response.status === 401) {
    // Nothing ran: the client may renew the token once and send the same operation again.
    throw response.headers.get("x-zaytra-execution") === "expired-before-execution"
      ? new Rejection(401, "TOKEN_EXPIRED", "rejected")
      : new Rejection(401, "SESSION_INVALID", "rejected");
  }
  if (response.status === 403) {
    const problem = (await response.json().catch(() => null)) as { error?: unknown } | null;
    throw new Rejection(
      403,
      problem?.error === "reauthentication_required"
        ? "REAUTHENTICATION_REQUIRED"
        : "ACCESS_DENIED",
    );
  }
  if (response.status === 400) {
    throw new Rejection(400, "INVALID_REQUEST");
  }
  if (!response.ok) {
    throw new Rejection(503, "AUTH_UNAVAILABLE");
  }
  const result = signed.safeParse(await response.json().catch(() => null));
  if (!result.success) {
    throw new Rejection(503, "AUTH_UNAVAILABLE");
  }
  return result.data;
}

/** The Ops GraphQL endpoint of the Admin server. It exists only on the Ops host. */
export async function handleOpsGraphql(
  req: Request,
  config: OpsAuthConfig,
  routes: (file: string) => OpsRoutes = loadOpsRoutes,
) {
  try {
    if (req.method !== "POST") {
      throw new Rejection(405, "INVALID_REQUEST");
    }
    const site = req.headers.get("sec-fetch-site");
    if (
      req.headers.get("origin") !== config.origin ||
      (site !== null && site !== "same-origin") ||
      req.headers.get("x-zaytra-admin") !== "1"
    ) {
      throw new Rejection(403, "FORBIDDEN");
    }
    if (
      req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
    ) {
      throw new Rejection(415, "INVALID_REQUEST");
    }
    const bearer = /^Bearer ([\w.-]+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
    if (!bearer || bearer.length > 16384) {
      throw new Rejection(401, "TOKEN_INVALID", "rejected");
    }
    const parsed = operation.safeParse(await readJson(req));
    if (!parsed.success) {
      throw new Rejection(400, "INVALID_REQUEST");
    }
    const { query, variables, operationName } = parsed.data;
    let document: DocumentNode;
    try {
      document = parse(query, { noLocation: true, maxTokens: 2000 });
    } catch {
      throw new Rejection(400, "GRAPHQL_PARSE_FAILED");
    }
    const root = rootOf(document, operationName);
    if (!root) {
      throw new Rejection(400, "SINGLE_ROOT_REQUIRED");
    }
    let table: OpsRoutes;
    try {
      table = routes(config.routesFile);
    } catch {
      throw new Rejection(503, "OPS_ROUTES_UNAVAILABLE");
    }
    const route = Object.hasOwn(table, root) ? table[root] : undefined;
    if (!route) {
      throw new Rejection(400, "OPERATION_NOT_FOUND");
    }
    const single = inlineFragments(document);
    if (!single) {
      throw new Rejection(400, "INVALID_REQUEST");
    }
    const forwarded = print({ kind: Kind.DOCUMENT, definitions: [single] });
    try {
      parse(forwarded, { noLocation: true, maxTokens: SERVICE_MAX_TOKENS });
    } catch {
      throw new Rejection(400, "QUERY_TOO_LARGE");
    }
    const body = {
      query: forwarded,
      ...(variables ? { variables } : {}),
      ...(operationName !== undefined ? { operationName } : {}),
    };
    const context = await signContext(config, bearer, route.service, body, target(req.headers));
    const upstream = await fetch(route.endpoint, {
      method: "POST",
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(30000),
      headers: {
        "content-type": "application/json",
        "x-zaytra-operator-context": context.token,
      },
      body: JSON.stringify(context.body),
    }).catch(() => {
      throw new Rejection(503, "OPS_SERVICE_UNAVAILABLE");
    });
    const text = await upstream.text();
    let result: unknown;
    try {
      result = text ? JSON.parse(text) : undefined;
    } catch {
      result = undefined;
    }
    if (
      result === undefined ||
      result === null ||
      typeof result !== "object" ||
      Array.isArray(result) ||
      !("data" in result || "errors" in result)
    ) {
      const code =
        upstream.status === 403
          ? "ACCESS_DENIED"
          : upstream.status === 400
            ? "INVALID_REQUEST"
            : "OPS_SERVICE_UNAVAILABLE";
      // A success status with no GraphQL result is a service fault, never a result.
      const status = upstream.ok || !upstream.status ? 502 : upstream.status;
      return reply({ data: null, errors: [{ message: code, extensions: { code } }] }, status);
    }
    return reply(result, upstream.status);
  } catch (error) {
    const issue =
      error instanceof Rejection ? error : new Rejection(503, "OPS_SERVICE_UNAVAILABLE");
    // `data: null` with one error is how the auth link recognizes an operation that never ran.
    return reply(
      { data: null, errors: [{ message: issue.code, extensions: { code: issue.code } }] },
      issue.status,
      issue.execution,
    );
  }
}
