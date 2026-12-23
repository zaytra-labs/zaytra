import type { UserError } from "../../kernel/BaseScript.js";
import { isBoundedObject, isUnsafeKey } from "../../kernel/userMetadata.js";
import type { CdnConfigurationUpdateInput } from "../../repositories/CdnConfigurationRepository.js";
import type { CdnRoutingRuleUpdateInput } from "../../repositories/CdnRoutingRuleRepository.js";
import { parsePublicAddress } from "../media/urlFetchPolicy.js";
import { normalizeConditions, RULE_JSON_LIMITS } from "./routingConditions.js";
import { validOverrides } from "./transformSchema.js";

/** Collects field errors, and refuses the fields that a command does not define. */
function fieldErrors(input: object, supported: readonly string[]) {
  const userErrors: UserError[] = [];
  const fail = (field: string, message: string, code = "INVALID_INPUT") =>
    userErrors.push({ field: [field], code, message });
  for (const field of Object.keys(input)) {
    if (!supported.includes(field)) {
      fail(field, `${field} is not supported`);
    }
  }
  return { userErrors, fail };
}

/** Trims the passed names and checks their length. */
function normalizeNames(
  values: Record<string, unknown>,
  limits: Record<string, number>,
  fail: (field: string, message: string) => void,
) {
  for (const [field, limit] of Object.entries(limits)) {
    if (values[field] === undefined) {
      continue;
    }
    const value = typeof values[field] === "string" ? values[field].trim() : "";
    values[field] = value;
    if (!value || value.length > limit) {
      fail(field, `${field} must contain from 1 to ${limit} characters`);
    }
  }
}

function checkFlags(
  values: Record<string, unknown>,
  flags: readonly string[],
  fail: (field: string, message: string) => void,
) {
  for (const field of flags) {
    if (values[field] !== undefined && typeof values[field] !== "boolean") {
      fail(field, `${field} must be a boolean`);
    }
  }
}

const CONFIGURATION_NAMES = { name: 128, provider: 64, signingMode: 32, transformStrategy: 64 };
const CONFIGURATION_FLAGS = ["enabled", "isDefault"];

/** Canonical form of the passed CDN configuration fields. */
export function normalizeConfiguration<T extends CdnConfigurationUpdateInput>(input: T) {
  const values: T = { ...input };
  const { userErrors, fail } = fieldErrors(input, [
    ...Object.keys(CONFIGURATION_NAMES),
    ...CONFIGURATION_FLAGS,
    "baseUrl",
    "pathPrefix",
    "secretRef",
    "urlTemplate",
    "providerConfig",
    "transformConfig",
  ]);
  normalizeNames(values as Record<string, unknown>, CONFIGURATION_NAMES, fail);
  checkFlags(values as Record<string, unknown>, CONFIGURATION_FLAGS, fail);
  if (input.baseUrl !== undefined) {
    const raw = input.baseUrl.trim();
    const url = raw.length <= 2048 ? parsePublicAddress(raw) : null;
    if (url) {
      values.baseUrl = url.href.replace(/\/+$/, "");
    } else {
      fail(
        "baseUrl",
        "baseUrl must be an absolute public HTTP(S) URL without credentials, query or fragment",
        "INVALID_BASE_URL",
      );
    }
  }
  if (input.pathPrefix !== undefined) {
    values.pathPrefix = input.pathPrefix.trim().replace(/^\/+|\/+$/g, "");
    if (
      // oxlint-disable-next-line no-control-regex
      /[\u0000-\u001f\u007f\\?#]|%(?:2e|2f|5c|3f|23|25)/i.test(values.pathPrefix) ||
      values.pathPrefix.split("/").some((segment) => segment === "." || segment === "..")
    ) {
      fail("pathPrefix", "pathPrefix must be a plain relative path");
    }
  }
  for (const field of ["secretRef", "urlTemplate"] as const) {
    if (input[field] !== undefined) {
      values[field] = input[field]?.trim() || null;
    }
  }
  for (const [field, code] of [
    ["providerConfig", "INVALID_PROVIDER_CONFIG"],
    ["transformConfig", "INVALID_TRANSFORM_CONFIGURATION"],
  ] as const) {
    if (input[field] === undefined) {
      continue;
    }
    values[field] = input[field] ?? {};
    if (!isBoundedObject(values[field], isUnsafeKey)) {
      fail(field, `${field} must be a limited JSON object without credentials`, code);
    }
  }
  return { values, userErrors };
}

const RULE_NAMES = { name: 128 };
const RULE_FLAGS = ["enabled"];

/** Canonical form of the passed routing rule fields. */
export function normalizeRoutingRule<T extends CdnRoutingRuleUpdateInput>(input: T) {
  const values: T = { ...input };
  const { userErrors, fail } = fieldErrors(input, [
    ...Object.keys(RULE_NAMES),
    ...RULE_FLAGS,
    "priority",
    "conditions",
    "transformOverrides",
  ]);
  normalizeNames(values as Record<string, unknown>, RULE_NAMES, fail);
  checkFlags(values as Record<string, unknown>, RULE_FLAGS, fail);
  const { priority } = input;
  if (
    priority !== undefined &&
    (!Number.isInteger(priority) || priority < 0 || priority > 1_000_000)
  ) {
    fail("priority", "priority must be an integer from 0 to 1000000");
  }
  if (input.conditions !== undefined) {
    const conditions = normalizeConditions(input.conditions ?? {});
    if (conditions) {
      values.conditions = conditions;
    } else {
      fail("conditions", "Invalid routing conditions", "INVALID_ROUTING_CONDITIONS");
    }
  }
  if (input.transformOverrides !== undefined) {
    values.transformOverrides = input.transformOverrides ?? {};
    if (
      !isBoundedObject(values.transformOverrides, isUnsafeKey, RULE_JSON_LIMITS) ||
      !validOverrides(values.transformOverrides)
    ) {
      fail("transformOverrides", "Invalid transform overrides", "INVALID_TRANSFORM_OVERRIDES");
    }
  }
  return { values, userErrors };
}
