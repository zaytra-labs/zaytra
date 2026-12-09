import type {
  FluentFieldsDef,
  ManyRelationFields,
  ManyRelationKeys,
  ToFieldsDef,
} from "./builder/fluent-types.js";
import type { FieldsDef, FilterOperators, ScalarValue } from "./types.js";

declare const descriptorBrand: unique symbol;
declare const refBrand: unique symbol;

/** An opaque immutable SELECT plan. void means no projection. */
export interface SubqueryDescriptor<Value> {
  readonly [descriptorBrand]: Value;
}

/** A reference resolves only in the immediate outer SELECT scope. */
export interface OuterFieldRef<Value> {
  readonly [refBrand]: Value;
}

type KnownValue<V> = 0 extends 1 & V ? never : unknown extends V ? never : V;
type ColumnValue<F> = F extends { readonly __columnValue?: infer V } ? KnownValue<V> : never;
type JoinFields<F> = F extends { join: { target: () => { getFieldsDef(): infer D } } }
  ? D extends FluentFieldsDef
    ? D
    : never
  : never;
type JoinKind<F> = F extends { join: { type: infer K } } ? K : never;
type SourceNullability<D extends FluentFieldsDef> = {
  [K in keyof D]: JoinKind<D[K]> extends never
    ? never
    : Extract<JoinKind<D[K]>, "right" | "full"> extends never
      ? never
      : null;
}[keyof D];

export type LocalScalarPaths<D extends FluentFieldsDef> = {
  [K in keyof D & string]: D[K] extends { join: object }
    ? never
    : [ColumnValue<D[K]>] extends [never]
      ? never
      : K;
}[keyof D & string];

export type ScalarPaths<D extends FluentFieldsDef> = string extends keyof D
  ? never
  : {
      [K in keyof D & string]: D[K] extends { join: object }
        ? `${K}.${ScalarPaths<JoinFields<D[K]>>}`
        : [ColumnValue<D[K]>] extends [never]
          ? never
          : K;
    }[keyof D & string];

export type FieldPathValue<
  D extends FluentFieldsDef,
  P extends string,
> = P extends `${infer Head}.${infer Tail}`
  ? Head extends keyof D
    ? | FieldPathValue<JoinFields<D[Head]>, Tail>
      | (Extract<JoinKind<D[Head]>, "left" | "full"> extends never ? never : null)
      | SourceNullability<D>
    : never
  : P extends keyof D
    ? ColumnValue<D[P]> | SourceNullability<D>
    : never;

export type RuntimeMembershipOperand<InputValue, ColumnValue> =
  InputValue[] | ([ColumnValue] extends [never] ? never : SubqueryDescriptor<ColumnValue | null>);

export type RuntimeFilterValue<Value = never> =
  | ScalarValue
  | (Omit<FilterOperators, "_in" | "_notIn"> & {
      _in?: RuntimeMembershipOperand<ScalarValue, Value> | null;
      _notIn?: RuntimeMembershipOperand<ScalarValue, Value> | null;
    });

/** The serializable NestedWhereInput remains a separate public contract. */
export type RuntimeWhereInput<
  Shape extends FieldsDef,
  Defs extends FluentFieldsDef = FluentFieldsDef,
> = {
  [K in keyof Shape & string]?: Shape[K] extends true
    ? RuntimeFilterValue<K extends keyof Defs ? ColumnValue<Defs[K]> : never>
    : Shape[K] extends FieldsDef
      ? | RuntimeWhereInput<Shape[K], K extends keyof Defs ? JoinFields<Defs[K]> : FluentFieldsDef>
        | RuntimeFilterValue<K extends keyof Defs ? ColumnValue<Defs[K]> : never>
      : never;
} & {
  _and?: RuntimeWhereInput<Shape, Defs>[] | null;
  _or?: RuntimeWhereInput<Shape, Defs>[] | null;
  _not?: RuntimeWhereInput<Shape, Defs> | null;
  _exists?: SubqueryDescriptor<unknown> | null;
  _notExists?: SubqueryDescriptor<unknown> | null;
} & {
  [K in ManyRelationKeys<Defs>]?: ManyRelationWhereInput<ManyRelationFields<Defs[K]>> | null;
};

/**
 * Quantifiers of a one-to-many relation: `_some` means at least one row, `_every` means all rows
 * (including when there are none), `_none` means no rows.
 */
export type ManyRelationWhereInput<D extends FluentFieldsDef> = {
  _some?: RuntimeWhereInput<ToFieldsDef<D>, D> | null;
  _every?: RuntimeWhereInput<ToFieldsDef<D>, D> | null;
  _none?: RuntimeWhereInput<ToFieldsDef<D>, D> | null;
};

export type SubqueryOptions<D extends FluentFieldsDef> = {
  where?: RuntimeWhereInput<ToFieldsDef<D>, D> | null;
  correlate?: {
    [K in LocalScalarPaths<D>]?: OuterFieldRef<FieldPathValue<D, K> | null>;
  };
};
