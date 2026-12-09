import type { NotificationTemplateVariable } from "@zaytra/broker-contracts";
import { E164_PATTERN } from "@zaytra/phone";
import { z } from "zod";

/**
 * The data contract of a definition, built from its catalogued variables. The variables are the
 * whole data: objects are strict, so a producer that sends a path the definition does not declare
 * fails the contract. `prefix.*` opens a subtree, `*` opens the root.
 */
export interface DefinitionDataContract {
  schema: z.ZodType<Record<string, unknown>>;
  /** Data the preview and test sends render: examples of every variable, two items per array. */
  sample: Record<string, unknown>;
}

/** A catalogued variable with the example the declaration may give for the sample data. */
export interface ContractVariable extends Omit<NotificationTemplateVariable, "children"> {
  example?: unknown;
  children?: readonly ContractVariable[];
}

interface PathNode {
  variable?: ContractVariable;
  open: boolean;
  children: Map<string, PathNode>;
}

const SAMPLE_DATE = "2026-01-15T12:30:00.000Z";
const SAMPLE_URL = "https://example.com/";
const SAMPLE_EMAIL = "olena@example.com";
const SAMPLE_PHONE = "+14155552671";

export function createDefinitionDataContract(
  variables: readonly ContractVariable[],
): DefinitionDataContract {
  const root = buildTree(variables, "");
  const schema = objectSchema(root) as unknown as z.ZodType<Record<string, unknown>>;
  const sample = objectSample(root) as Record<string, unknown>;
  const checked = schema.safeParse(sample);
  if (!checked.success) {
    const issue = checked.error.issues[0];
    throw new Error(
      `Example of ${issue?.path.join(".") || "data"} does not match its variable: ${issue?.message}`,
    );
  }
  return { schema, sample };
}

/** Variables of an `ARRAY` repeat its path; the element schema uses the rest of the path. */
function buildTree(variables: readonly ContractVariable[], prefix: string): PathNode {
  const root: PathNode = { open: false, children: new Map() };
  for (const variable of variables) {
    if (prefix && !variable.path.startsWith(`${prefix}.`)) {
      throw new Error(`Variable ${variable.path} must be nested under the array ${prefix}`);
    }
    const path = prefix ? variable.path.slice(prefix.length + 1) : variable.path;
    if (path === "*") {
      root.open = true;
      continue;
    }
    const wildcard = path.endsWith(".*");
    const segments = (wildcard ? path.slice(0, -2) : path).split(".");
    let node = root;
    for (const segment of segments) {
      if (segment.length === 0) {
        throw new Error(`Variable path ${variable.path} has an empty segment`);
      }
      let child = node.children.get(segment);
      if (!child) {
        child = { open: false, children: new Map() };
        node.children.set(segment, child);
      }
      node = child;
    }
    if (wildcard) {
      node.open = true;
    } else {
      if (node.variable) {
        throw new Error(`Variable ${variable.path} is declared twice`);
      }
      node.variable = variable;
    }
  }
  return root;
}

function objectSchema(node: PathNode): z.ZodTypeAny {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const [segment, child] of node.children) {
    shape[segment] = nodeSchema(child);
  }
  const object = z.object(shape);
  return node.open ? object.passthrough() : object.strict();
}

function nodeSchema(node: PathNode): z.ZodTypeAny {
  const required = node.variable?.required ?? hasRequiredDescendant(node);
  let schema: z.ZodTypeAny;
  if (node.variable && node.children.size === 0 && !node.open) {
    schema = variableSchema(node.variable);
  } else if (node.open && node.children.size === 0) {
    schema = z.record(z.string(), z.unknown());
  } else {
    if (node.variable) {
      throw new Error(
        `Variable ${node.variable.path} cannot have nested paths; declare array items as children`,
      );
    }
    schema = objectSchema(node);
  }
  return required ? schema : schema.nullable().optional();
}

function hasRequiredDescendant(node: PathNode): boolean {
  for (const child of node.children.values()) {
    if (child.variable?.required || hasRequiredDescendant(child)) {
      return true;
    }
  }
  return false;
}

function variableSchema(variable: ContractVariable): z.ZodTypeAny {
  switch (variable.type) {
    case "STRING":
      return z.string();
    case "NUMBER":
      return z.number().finite();
    case "BOOLEAN":
      return z.boolean();
    case "DATE":
      return z.string().datetime({ offset: true });
    case "URL":
      return z
        .string()
        .url()
        .refine((value) => /^https?:\/\//iu.test(value), { message: "URL must use http or https" });
    case "EMAIL":
      return z.string().email();
    case "PHONE":
      return z.string().regex(E164_PATTERN, "Phone number must be in E.164 format");
    case "ARRAY":
      return z.array(
        variable.children && variable.children.length > 0
          ? objectSchema(buildTree(variable.children, variable.path))
          : z.unknown(),
      );
  }
}

function objectSample(node: PathNode): Record<string, unknown> {
  return Object.fromEntries(
    [...node.children].map(([segment, child]) => [segment, nodeSample(child, segment)]),
  );
}

/** Optional variables are filled too, so a preview shows every part of the template. */
function nodeSample(node: PathNode, segment: string): unknown {
  if (node.variable && node.children.size === 0 && !node.open) {
    return variableSample(node.variable, segment);
  }
  return objectSample(node);
}

function variableSample(variable: ContractVariable, segment: string): unknown {
  if (variable.example !== undefined) {
    return variable.example;
  }
  switch (variable.type) {
    case "STRING":
      return segment;
    case "NUMBER":
      return 2;
    case "BOOLEAN":
      return true;
    case "DATE":
      return SAMPLE_DATE;
    case "URL":
      return SAMPLE_URL;
    case "EMAIL":
      return SAMPLE_EMAIL;
    case "PHONE":
      return SAMPLE_PHONE;
    case "ARRAY": {
      if (!variable.children || variable.children.length === 0) {
        return [];
      }
      const item = objectSample(buildTree(variable.children, variable.path));
      return [item, item];
    }
  }
}
