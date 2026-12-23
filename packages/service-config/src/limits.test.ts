import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LimitsService,
  registerLimits,
  policyAt,
  limitSchema,
  validateTerm,
  type GateDeclaration,
  type MaxDeclaration,
  gauges,
  type GaugeDeclaration,
  type GaugeTerm,
  type Snapshot,
} from "./limits.js";

const hard = (value: number): GaugeTerm => ({ kind: "GAUGE", mode: "HARD", unit: "count", value });
const key = "catalog.items";
const declaration: GaugeDeclaration = {
  key,
  kind: "GAUGE",
  unit: "count",
  scope: "project",
  min: 0,
  max: 100,
  modes: ["HARD", "UNLIMITED"],
  capabilityStatus: "AVAILABLE",
  countedAs: "Items including reservations",
  checkedAt: "createItem",
  default: hard(5),
};
const owner = new LimitsService("catalog", [declaration]);
const snapshot = (revision: number): Snapshot => ({
  revision,
  service: "catalog",
  scope: "organization",
  target: "org",
  limits: { [key]: hard(5) },
});

describe("Resource limits", () => {
  it("SC-gvg2 accepts revision gaps, preserves unknown terms and never regresses a consumer", () => {
    const two = snapshot(2);
    const next = snapshot(5);
    next.limits["catalog.future"] = hard(22);
    const five = owner.install(two, next, "organization", "org");
    assert.equal(five.limits["catalog.future"]?.value, 22);
    assert.deepEqual(owner.evaluate(five, key), hard(5));
    assert.equal(owner.evaluate(five, "catalog.future"), null);
    assert.equal(owner.install(five, snapshot(4), "organization", "org"), five);
    assert.equal(owner.install(five, structuredClone(five), "organization", "org"), five);
    assert.throws(() => owner.install(five, snapshot(5), "organization", "org"), /POLICY_CONFLICT/);
    assert.throws(
      () => owner.install(five, { ...snapshot(6), target: "other" }, "organization", "org"),
      /Invalid snapshot/,
    );
    assert.throws(
      () => owner.install({ ...five, service: "other" }, snapshot(6), "organization", "org"),
      /Invalid previous/,
    );
  });
  it("SC-gvg1 counts the pending slot and permits reductions even with missing terms", () => {
    const state = snapshot(1);
    assert.equal(owner.admission(state, key, 4), null);
    assert.equal(owner.admission(state, key, 5), "LIMIT_EXCEEDED");
    assert.equal(owner.admission(state, key, 6, -1), null);
    assert.equal(owner.admission(undefined, key, 6, -1), null);
    assert.equal(owner.admission(undefined, key, 0), "POLICY_UNAVAILABLE");
    state.limits[key] = { ...hard(1), value: null, mode: "UNLIMITED" };
    assert.equal(owner.admission(state, key, 1000), null);
  });
  it("keeps a malformed override local to its project", () => {
    const state = snapshot(2);
    state.projects = {
      alpha: { [key]: hard(0) },
      beta: { [key]: hard(101) },
      gamma: { [key]: { ...hard(1), unit: "bytes" } },
    };
    assert.equal(owner.admission(state, key, 0, 1, "alpha"), "LIMIT_EXCEEDED");
    assert.equal(owner.admission(state, key, 0, 1, "beta"), "POLICY_UNAVAILABLE");
    assert.equal(owner.admission(state, key, 0, 1, "gamma"), "POLICY_UNAVAILABLE");
    assert.equal(owner.admission(state, key, 0, 1, "delta"), null);
  });
  it("does not partially register an invalid extension", () => {
    const entry = { service: "catalog", value: [declaration] };
    registerLimits([entry]);
    try {
      assert.throws(() => registerLimits([entry, entry]), /duplicate/);
      assert.throws(() => registerLimits([{ ...entry, service: "other" }]), /Invalid limit owner/);
      assert.deepEqual(gauges(), [declaration]);
    } finally {
      registerLimits([]);
    }
  });
});

const feature: GateDeclaration = {
  key: "catalog.export",
  kind: "GATE",
  scope: "organization",
  checkedAt: "export",
  capabilityStatus: "AVAILABLE",
  default: { kind: "GATE", value: false },
};
const max: MaxDeclaration = {
  key: "catalog.file",
  kind: "MAX",
  scope: "project",
  checkedAt: "upload",
  unit: "bytes",
  modes: ["HARD"],
  min: 1,
  max: 100,
  capabilityStatus: "AVAILABLE",
  default: { kind: "MAX", unit: "bytes", mode: "HARD", value: 42 },
};
const catalog = new LimitsService("catalog", [feature, max, declaration]);

describe("Declared capabilities", () => {
  it("SC-q6gt rejects numeric gates and incompatible numeric declarations", () => {
    for (const extra of [
      { unit: "count" },
      { modes: ["HARD"] },
      { min: 0 },
      { max: 1 },
      { countedAs: "features" },
      { default: { kind: "GATE", value: 1 } },
      { default: hard(1) },
    ]) {
      assert.equal(limitSchema.safeParse({ ...feature, ...extra }).success, false);
    }
    for (const change of [
      { max: 0 },
      { min: -1 },
      { min: 1.5 },
      { defaultCeiling: 101 },
      { modes: ["UNLIMITED"] },
      { default: { ...max.default, value: 0 } },
      { default: { ...max.default, mode: "UNLIMITED" } },
      { default: { ...max.default, unit: "count" } },
      { default: { ...max.default, value: null } },
    ]) {
      assert.equal(limitSchema.safeParse({ ...max, ...change }).success, false);
    }
    assert.throws(
      () => validateTerm(feature, { ...feature.default, value: "false" }),
      /INVALID_LIMIT/,
    );
    assert.throws(() => validateTerm(max, { ...max.default, value: 101 }), /INVALID_LIMIT/);
    assert.throws(
      () => validateTerm(max, { ...max.default, value: Number.MAX_SAFE_INTEGER + 1 }),
      /INVALID_LIMIT/,
    );
    assert.deepEqual(validateTerm(max, max.default), max.default);
  });

  it("SC-q6gu preserves opaque values and repairs only the unavailable dependencies", () => {
    const broken = snapshot(1);
    broken.limits[feature.key] = hard(1);
    broken.limits["catalog.new"] = { kind: "FUTURE", raw: [4, 2] } as never;
    const one = catalog.install(undefined, broken, "organization", "org");
    assert.deepEqual(one.limits["catalog.new"], { kind: "FUTURE", raw: [4, 2] });
    assert.equal(catalog.gate(one, feature.key), "POLICY_UNAVAILABLE");
    assert.equal(catalog.maximum(one, max.key, 1, "project"), "POLICY_UNAVAILABLE");
    assert.equal(catalog.admission(one, key, 0), null);
    assert.deepEqual(catalog.unavailable(one), [feature.key, max.key]);
    const fixed = structuredClone(one);
    fixed.revision = 8;
    fixed.limits[feature.key] = feature.default!;
    fixed.limits[max.key] = max.default!;
    fixed.projects = { smaller: { [max.key]: { ...max.default!, value: 9 } } };
    const installed = catalog.install(one, fixed, "organization", "org");
    assert.deepEqual(catalog.unavailable(installed), []);
    assert.equal(catalog.gate(installed, feature.key), "FEATURE_DISABLED");
    assert.equal(catalog.maximum(installed, max.key, 42, "other"), null);
    assert.equal(catalog.maximum(installed, max.key, 10, "smaller"), "LIMIT_EXCEEDED");
    assert.equal(catalog.maximum(installed, max.key, 9, "smaller"), null);
    const downgraded = new LimitsService("catalog", [feature, { ...max, max: 10 }]);
    assert.equal(downgraded.maximum(installed, max.key, 1, "other"), "POLICY_UNAVAILABLE");
    assert.equal(downgraded.maximum(installed, max.key, 1, "smaller"), null);
  });

  it("SC-s8dp evaluates complete frames offline, including exact boundaries and project fallbacks", () => {
    const start = "2030-01-01T00:00:00Z";
    const end = "2030-01-03T00:00:00Z";
    const state = snapshot(1);
    state.limits[feature.key] = feature.default!;
    state.schedule = [
      {
        effectiveAt: start,
        limits: { ...state.limits, [feature.key]: { kind: "GATE", value: true } },
        projects: { p: { [key]: hard(1) } },
      },
      { effectiveAt: end, limits: { ...state.limits, [key]: hard(7) } },
    ];
    const stored = catalog.install(undefined, state, "organization", "org");
    assert.equal(
      catalog.gate(policyAt(stored, Date.parse(start) - 1), feature.key),
      "FEATURE_DISABLED",
    );
    assert.equal(catalog.gate(policyAt(stored, Date.parse(start)), feature.key), null);
    assert.deepEqual(catalog.evaluate(stored, key, "p", Date.parse(end) - 1), hard(1));
    assert.deepEqual(catalog.evaluate(stored, key, "p", Date.parse(end)), hard(7));
    assert.equal(catalog.gate(policyAt(stored, Date.parse(end)), feature.key), "FEATURE_DISABLED");
    assert.throws(
      () =>
        catalog.install(
          undefined,
          { ...state, schedule: [...state.schedule!].reverse() },
          "organization",
          "org",
        ),
      /Invalid schedule/,
    );
  });
});
