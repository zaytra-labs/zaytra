import type { ObjectSchema } from "./schema.js";
import type { WhereFieldMapperScope } from "./where-transform.js";
import type { OuterFieldRef, SubqueryDescriptor } from "./subquery-types.js";
import { InvalidFilterError } from "./errors.js";

/** @internal */
export type QuerySource = {
  schema: ObjectSchema;
  identity: object;
  mapperScope?: WhereFieldMapperScope;
};

type DescriptorData = {
  source: QuerySource;
  select?: string;
  where?: unknown;
  correlate: Record<string, unknown>;
};
type RefData = { identity: object; path: string };

// The build publishes several entrypoint bundles. A shared opaque registry
// keeps token recognition consistent between the main import, /cursor and /relay.
const registryKey = Symbol.for("@zaytra/drizzle-query/runtime-descriptors/v1");
type RuntimeRegistry = {
  descriptors: WeakMap<object, DescriptorData>;
  refs: WeakMap<object, RefData>;
};
const runtime = globalThis as typeof globalThis & { [registryKey]?: RuntimeRegistry };
if (!runtime[registryKey]) {
  Object.defineProperty(runtime, registryKey, {
    value: { descriptors: new WeakMap(), refs: new WeakMap() },
  });
}
const { descriptors, refs } = runtime[registryKey]!;

export function getDescriptor(value: unknown): DescriptorData | undefined {
  return typeof value === "object" && value !== null ? descriptors.get(value) : undefined;
}

export function getOuterRef(value: unknown): RefData | undefined {
  return typeof value === "object" && value !== null ? refs.get(value) : undefined;
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * A snapshot of the input without traversing the builder and without mutable Dates in the
 * descriptor.
 */
export function copyRuntimeInput<T>(value: T, path = "where", active = new Set<object>()): T {
  if (getDescriptor(value) || getOuterRef(value)) {
    return value;
  }
  if (value instanceof Date) {
    return new Date(value.getTime()) as T;
  }
  if (typeof value === "function" || typeof value === "symbol") {
    throw new InvalidFilterError(path, "Expected a runtime filter value");
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  if (active.has(value)) {
    throw new InvalidFilterError(path, "Cyclic runtime input");
  }
  if (!Array.isArray(value) && !isPlainRecord(value)) {
    throw new InvalidFilterError(path, "Expected a plain runtime object");
  }
  active.add(value);
  try {
    const result = Array.isArray(value)
      ? value.map((item, index) => copyRuntimeInput(item, `${path}[${index}]`, active))
      : Object.fromEntries(
          Object.entries(value).map(([key, item]) => [
            key,
            copyRuntimeInput(item, `${path}.${key}`, active),
          ]),
        );
    return Object.freeze(result) as T;
  } finally {
    active.delete(value);
  }
}

export function resolveScalarPath(
  schema: ObjectSchema,
  path: unknown,
  errorPath: string,
  local = false,
): string {
  if (typeof path !== "string" || path.length === 0 || (local && path.includes("."))) {
    throw new InvalidFilterError(errorPath, "Expected one available scalar field path");
  }
  const parts = path.split(".");
  let current = schema;
  for (let index = 0; index < parts.length; index++) {
    const field = current.getField(parts[index]);
    if (!field || (index === parts.length - 1 ? !!field.join : !field.join)) {
      throw new InvalidFilterError(errorPath, `Unavailable scalar field "${path}"`);
    }
    if (field.join) {
      current = field.join.schema();
    }
  }
  return path;
}

export function createOuterRef<Value>(source: QuerySource, path: string): OuterFieldRef<Value> {
  resolveScalarPath(source.schema, path, "ref", true);
  const ref = Object.freeze({});
  refs.set(ref, { identity: source.identity, path });
  return ref as OuterFieldRef<Value>;
}

export function createSubqueryDescriptor<Value>(
  source: QuerySource,
  options: unknown,
): SubqueryDescriptor<Value> {
  if (!isPlainRecord(options)) {
    throw new InvalidFilterError("subquery", "Expected options");
  }
  for (const key of Object.keys(options)) {
    if (!["select", "where", "correlate"].includes(key)) {
      throw new InvalidFilterError(`subquery.${key}`, "Unsupported subquery option");
    }
  }
  const select =
    options.select === undefined
      ? undefined
      : resolveScalarPath(source.schema, options.select, "subquery.select");
  const correlate = options.correlate ?? {};
  if (!isPlainRecord(correlate)) {
    throw new InvalidFilterError("subquery.correlate", "Expected correlation pairs");
  }
  for (const [local, ref] of Object.entries(correlate)) {
    resolveScalarPath(source.schema, local, `subquery.correlate.${local}`, true);
    if (!getOuterRef(ref)) {
      throw new InvalidFilterError(`subquery.correlate.${local}`, "Expected outer field reference");
    }
  }
  const descriptor = Object.freeze({});
  descriptors.set(descriptor, {
    source,
    select,
    where: copyRuntimeInput(options.where, "subquery.where"),
    correlate: copyRuntimeInput(correlate, "subquery.correlate"),
  });
  return descriptor as SubqueryDescriptor<Value>;
}
