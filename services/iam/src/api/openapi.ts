import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import {
  ACCOUNT_OPERATIONS,
  accountOperation,
  type AccountOperation,
} from "../auth/accountCommands.js";
import { AUTH_FORM, CREDENTIAL_PASSWORD_POLICY, authMethodPolicy } from "../auth/authMethods.js";
import { createEffectiveApplicationAuthRouteManifest } from "../auth/applicationAuthRouteManifest.js";
import { oauthScopes } from "../auth/applicationOAuthPolicy.js";

type JsonObject = Record<string, unknown>;
type Kind = "platform" | "application";
const appBase = "/auth/applications/{applicationId}";
const metadata = "/.well-known/oauth-authorization-server";
const overridesPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../docs/application-auth.openapi.overrides.yaml",
);
const schema = (name: string) => ({ $ref: "#/components/schemas/" + name });
const parameter = (name: string) => ({ $ref: "#/components/parameters/" + name });
const string = { type: "string" };
const email = { ...string, format: "email" };
const object = (properties: JsonObject, required = Object.keys(properties)) => ({
  type: "object",
  additionalProperties: false,
  ...(required.length ? { required } : {}),
  properties,
});
const json = (body: JsonObject) => ({ content: { "application/json": { schema: body } } });
function fullPolicy(kind: Kind) {
  const application = kind === "application";
  return authMethodPolicy(
    kind,
    {
      registrationMode: "open",
      emailVerificationRequired: true,
      passwordSignInEnabled: true,
      passwordSignUpEnabled: true,
      passwordResetEnabled: true,
      emailOtpSignInEnabled: true,
      emailOtpSignUpEnabled: application,
      phoneOtpSignInEnabled: application,
      phoneOtpSignUpEnabled: application,
    },
    { verification: true, reset: true, emailOtp: true, sms: application },
    application
      ? [
          { provider: "google", enabled: true },
          { provider: "facebook", enabled: true },
        ]
      : [],
  );
}

const commands: Record<
  AccountOperation,
  { summary: string; fields?: JsonObject; status?: string[]; description?: string }
> = {
  "two-factor/enable": {
    summary: "Start authenticator setup and display the recovery codes once",
    fields: { password: schema("CredentialPassword") },
    status: ["setup"],
  },
  "two-factor/confirm": {
    summary: "Confirm the authenticator and end all sessions",
    fields: { code: { ...string, pattern: "^[0-9]{6}$" } },
    status: ["factor_enabled"],
  },
  "two-factor/disable": {
    summary: "Remove the authenticator and end all sessions",
    fields: { password: schema("CredentialPassword") },
    status: ["factor_disabled"],
  },
  sessions: { summary: "List active sessions and credential capabilities" },
  "sessions/revoke": {
    summary: "Revoke one other session",
    fields: { sessionId: { ...string, maxLength: 1024 } },
    status: ["revoked"],
    description:
      "Use the public ID from the device list. Unknown and foreign IDs return 404. Use logout for this device.",
  },
  "sessions/revoke-others": { summary: "Revoke all other sessions", status: ["revoked"] },
  "sessions/revoke-all": { summary: "Revoke all sessions including this one", status: ["revoked"] },
  "password/change": {
    summary: "Change the password and revoke other sessions",
    fields: { currentPassword: schema("CredentialPassword"), newPassword: schema("NewPassword") },
    status: ["password_changed"],
  },
  "email/change": {
    summary: "Change the address or request confirmation",
    fields: {
      currentPassword: schema("CredentialPassword"),
      newEmail: { ...email, maxLength: 254 },
    },
    status: ["email_changed", "verification_required"],
    description:
      "Mandatory verification and active operators require an email link. Otherwise the new address takes effect immediately and is unverified.",
  },
  "email/confirm": {
    summary: "Confirm the new address from the original session",
    fields: { ticket: { ...string, pattern: "^[A-Za-z0-9_-]{43}$" } },
    status: ["email_changed"],
  },
  "email/cancel": { summary: "Cancel the pending address change", status: ["cancelled"] },
  "password/set": {
    summary: "Set a password for an account that has none",
    fields: { newPassword: schema("NewPassword") },
    status: ["password_set"],
    description:
      "Available when password sign-in is enabled and the account has an email address but no password. An existing password returns 409 password_exists.",
  },
  "profile/update": {
    summary: "Replace the first and last name",
    fields: {
      firstName: { ...string, minLength: 1, maxLength: AUTH_FORM.nameMaxLength },
      lastName: {
        ...string,
        nullable: true,
        minLength: 1,
        maxLength: AUTH_FORM.nameMaxLength,
      },
    },
    status: ["profile_updated"],
    description: "Application realms only. A null last name clears it.",
  },
};

function operationSuffix(path: string) {
  return path
    .split(/[^a-z0-9]+/iu)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

function headlessAccount(key: AccountOperation): JsonObject {
  const { summary, fields = {}, description = "", status } = commands[key];
  const scope = ACCOUNT_OPERATIONS[key].scope;
  const fresh =
    key.startsWith("sessions/") || key.startsWith("two-factor/") || key === "password/set"
      ? " Requires authentication within the last ten minutes."
      : "";
  const request = object(
    {
      ...fields,
      ...(key === "email/change"
        ? {
            confirm_uri: {
              ...string,
              format: "uri",
              description: "Registered origin, no query or fragment. Required for confirmation.",
            },
          }
        : {}),
    },
    Object.keys(fields),
  );
  const result = status
    ? object({
        status: { ...string, enum: status },
        ...(key === "two-factor/enable"
          ? {
              totpURI: { ...string, format: "uri" },
              backupCodes: { type: "array", items: string },
            }
          : {}),
        ...(status.includes("revoked") ? { revoked: { type: "integer", minimum: 0 } } : {}),
      })
    : schema("AccountSessions");
  return {
    tags: ["Account"],
    operationId: "applicationHeadlessAccount" + operationSuffix(key),
    summary,
    description:
      (
        description +
        fresh +
        " Requires " +
        scope +
        " on the active access token of the same client."
      ).trim() + "\n",
    "x-required-scope": scope,
    security: [{ oauthClientBasic: [] }],
    parameters: [
      "ApplicationId",
      "HeadlessEndUserAccessToken",
      "HeadlessEndUserIp",
      "HeadlessEndUserAgent",
    ].map(parameter),
    ...(status ? { requestBody: { required: true, ...json(request) } } : {}),
    responses: {
      "200": { description: summary, ...json(result) },
      ...Object.fromEntries(
        ["400", "401", "403", "404", "409", "429", "503"].map((code) => [
          code,
          { $ref: "#/components/responses/HeadlessError" },
        ]),
      ),
    },
  };
}

function platformOperation(source: JsonObject, path: string) {
  const copy = JSON.parse(
    JSON.stringify(source)
      .replaceAll(
        "#/components/schemas/AuthorizationServerMetadata",
        "#/components/schemas/PlatformAuthorizationServerMetadata",
      )
      .replaceAll(
        "#/components/schemas/OpenIdProviderMetadata",
        "#/components/schemas/PlatformOpenIdProviderMetadata",
      )
      .replaceAll(
        "#/components/schemas/HeadlessPasswordSignUpRequest",
        "#/components/schemas/PlatformPasswordSignUpRequest",
      )
      .replaceAll(
        "#/components/schemas/HeadlessPasswordResetRequest",
        "#/components/schemas/PlatformPasswordResetRequest",
      )
      .replaceAll("#/components/schemas/NewPassword", "#/components/schemas/PlatformNewPassword")
      .replaceAll(
        "#/components/schemas/OAuthTokenRequest",
        "#/components/schemas/PlatformTokenRequest",
      )
      .replaceAll(
        "#/components/schemas/OAuthTokenInspectionRequest",
        "#/components/schemas/PlatformTokenInspectionRequest",
      )
      .replaceAll(
        "urn:zaytra:application:00000000-0000-0000-0000-000000000000",
        "urn:zaytra:admin",
      ),
  ) as JsonObject;
  copy.operationId = "platform" + String(source.operationId).replace(/application/iu, "");
  copy.parameters = ((copy.parameters ?? []) as JsonObject[]).filter(
    (item) => item.$ref !== parameter("ApplicationId").$ref,
  );
  if (["/oauth2/token", "/oauth2/introspect", "/oauth2/revoke"].includes(path)) {
    copy.security = [{ oauthClientBasic: [] }];
    copy.description = [
      "Use Admin with client_secret_basic and urn:zaytra:admin.",
      path === "/oauth2/revoke" ? source.description : undefined,
    ]
      .filter(Boolean)
      .join(" ");
  }
  return copy;
}

/** Build only public IAM shapes. Native provider models contain session credentials. */
export async function buildPublicDocument(): Promise<JsonObject> {
  const document = YAML.parse(await readFile(overridesPath, "utf8"));
  const schemas = document.components.schemas;
  const paths: Record<string, Record<string, JsonObject>> = {};
  const source = document.paths;
  schemas.CredentialPassword = { ...string, format: "password", ...CREDENTIAL_PASSWORD_POLICY };
  schemas.OtpCode = { ...string, pattern: `^${AUTH_FORM.otpPattern}$` };
  schemas.PhoneNumber = { ...string, pattern: `^${AUTH_FORM.phonePattern}$` };
  schemas.PlatformAccountSessions = structuredClone(schemas.AccountSessions);
  schemas.PlatformAccountSessions.properties.twoFactorEnabled = { type: "boolean" };
  schemas.PlatformAccountSessions.properties.requireMfa = { type: "boolean" };
  schemas.PlatformAccountSessions.required.push("twoFactorEnabled", "requireMfa");
  schemas.PlatformStepResult = structuredClone(schemas.HeadlessStepResult);
  schemas.PlatformStepResult.properties.status.enum.push(
    "two_factor_required",
    "two_factor_setup_required",
  );
  schemas.PlatformStepResult.properties.totpURI = {
    ...string,
    description: "Only during mandatory first enrollment",
  };
  schemas.PlatformStepResult.properties.backupCodes = { type: "array", items: string };
  const passwordPath = "/headless/v1/transactions/{transaction}/password/sign-in";
  const factorPath = "/headless/v1/transactions/{transaction}/two-factor/verify";
  const factor = structuredClone(source[appBase + passwordPath].post);
  factor.operationId = "verifyApplicationSecondFactor";
  factor.summary =
    "Confirm first enrollment with TOTP or complete a password challenge with TOTP or a backup code";
  factor.requestBody = {
    required: true,
    ...json({
      oneOf: [
        object({
          method: { ...string, enum: ["totp"] },
          code: { ...string, pattern: "^[0-9]{6}$" },
        }),
        object({
          method: { ...string, enum: ["backup"] },
          code: { ...string, minLength: 1, maxLength: 64 },
        }),
      ],
    }),
  };
  source[appBase + factorPath] = { post: factor };
  const platformMetadata = structuredClone(schemas.AuthorizationServerMetadata);
  platformMetadata.properties.scopes_supported.items.enum = [...oauthScopes("platform")];
  for (const name of ["token", "introspection", "revocation"]) {
    platformMetadata.properties[name + "_endpoint_auth_methods_supported"] = {
      type: "array",
      items: { ...string, enum: ["client_secret_basic"] },
    };
  }
  schemas.PlatformAuthorizationServerMetadata = platformMetadata;
  schemas.PlatformOpenIdProviderMetadata = structuredClone(schemas.OpenIdProviderMetadata);
  schemas.PlatformOpenIdProviderMetadata.allOf[0] = schema("PlatformAuthorizationServerMetadata");
  schemas.PlatformPasswordSignUpRequest = structuredClone(schemas.HeadlessPasswordSignUpRequest);
  schemas.PlatformPasswordSignUpRequest.required = ["email", "password"];
  schemas.PlatformPasswordResetRequest = structuredClone(schemas.HeadlessPasswordResetRequest);
  schemas.PlatformPasswordSignUpRequest.properties.password = schema("PlatformNewPassword");
  schemas.PlatformPasswordResetRequest.properties.password = schema("PlatformNewPassword");
  for (const name of ["TokenRequest", "TokenInspectionRequest"]) {
    const value = structuredClone(schemas["OAuth" + name]);
    delete value.properties.client_secret;
    value.properties.client_id = { ...string, enum: ["zaytra-admin"] };
    if (value.properties.resource) {
      value.properties.resource = { ...string, enum: ["urn:zaytra:admin"] };
    }
    schemas["Platform" + name] = value;
    const ops = structuredClone(value);
    ops.properties.client_id.enum = ["zaytra-ops"];
    if (ops.properties.resource) {
      ops.properties.resource.enum = ["urn:zaytra:ops"];
    }
    schemas["Ops" + name] = ops;
  }
  for (const kind of ["application", "platform"] as const) {
    const policy = fullPolicy(kind);
    const { minLength, maxLength } = policy.methods.password;
    schemas[kind === "platform" ? "PlatformNewPassword" : "NewPassword"] = {
      ...string,
      format: "password",
      minLength,
      maxLength,
    };
    const base = kind === "platform" ? "/auth/platform" : appBase;
    const manifest = createEffectiveApplicationAuthRouteManifest(policy);
    for (const entry of manifest.allowedRoutes) {
      const path = entry.path;
      const method = entry.method.toLowerCase();
      const key = path.startsWith("/headless/v1/account/")
        ? accountOperation(path.slice("/headless/v1/account/".length))
        : undefined;
      let operation = structuredClone(source[appBase + path]?.[method]);
      if (key) {
        operation = headlessAccount(key);
      } else if (entry.pathKind === "social-callback") {
        operation = {
          operationId: method + "ApplicationSocial" + operationSuffix(path),
          tags: ["Social authentication"],
          summary: "Complete sign-in or account linking with the configured provider",
          parameters: [parameter("ApplicationId")],
          responses: {
            "302": { description: "Return to the registered client" },
            default: { description: "Invalid or expired provider response" },
          },
        };
      }
      if (!operation) {
        throw new Error("Missing OpenAPI operation for " + method + " " + path);
      }
      if (path.startsWith("/headless/v1/account/connections") && operation.security) {
        const scope = method === "get" ? "account.connections.read" : "account.connections.write";
        operation["x-required-scope"] = scope;
        operation.description = ((operation.description ?? "") + " Requires " + scope + ".").trim();
        operation.responses["403"] = { $ref: "#/components/responses/HeadlessError" };
      }
      if (
        kind === "platform" &&
        (path === passwordPath || path === "/headless/v1/account/sessions")
      ) {
        const sessions = path.endsWith("/sessions");
        operation.responses["200"] = {
          description: sessions
            ? "Active sessions and authenticator status"
            : "Login or factor challenge",
          ...json(schema(sessions ? "PlatformAccountSessions" : "PlatformStepResult")),
        };
      }
      if (path === "/headless/v1/transactions") {
        operation["x-supported-scopes"] = [...oauthScopes(kind)];
      }
      (paths[base + path] ??= {})[method] =
        kind === "platform" ? platformOperation(operation, path) : operation;
    }
    if (kind !== "platform") {
      continue;
    }
    const root = source[metadata + appBase].get;
    paths[metadata + base] = {
      get: kind === "platform" ? platformOperation(root, metadata) : root,
    };
  }
  for (const [path, entry] of Object.entries(paths)) {
    if (!path.includes("/auth/platform")) {
      continue;
    }
    const ops = structuredClone(entry);
    for (const operation of Object.values(ops)) {
      operation.operationId = "ops" + String(operation.operationId).slice("platform".length);
    }
    paths[path.replace("/auth/platform", "/auth/ops")] = JSON.parse(
      JSON.stringify(ops)
        .replaceAll("#/components/schemas/PlatformToken", "#/components/schemas/OpsToken")
        .replaceAll("urn:zaytra:admin", "urn:zaytra:ops")
        .replaceAll("zaytra-admin", "zaytra-ops")
        .replaceAll("Use Admin with", "Use Ops with"),
    );
  }
  for (const [path, item] of Object.entries(source)) {
    if (
      path.startsWith("/auth/platform/email/") ||
      path === "/auth/platform/operator-invitations/accept"
    ) {
      paths[path] = item as Record<string, JsonObject>;
    }
  }
  // Serialize each operation independently so YAML clients do not need to
  // raise their alias-expansion limits for shared schema and response objects.
  document.paths = JSON.parse(JSON.stringify(paths));
  return document;
}

export default async function generateOpenApi(): Promise<Record<string, JsonObject>> {
  const document = await buildPublicDocument();
  assertContract(document);
  return { "docs/application-auth.openapi.yaml": document };
}

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function assertContract(document: JsonObject): void {
  const paths = document.paths;
  if (!isObject(paths) || Object.keys(paths).length === 0) {
    throw new Error("Generated application auth OpenAPI has no paths");
  }

  const operationIds = new Set<string>();
  for (const [path, pathItem] of Object.entries(paths)) {
    if (!isObject(pathItem)) {
      continue;
    }
    for (const [method, operation] of Object.entries(pathItem)) {
      if (method !== "get" && method !== "post") {
        continue;
      }
      if (!isObject(operation) || typeof operation.operationId !== "string") {
        throw new Error(`Missing operationId for ${method.toUpperCase()} ${path}`);
      }
      if (operationIds.has(operation.operationId)) {
        throw new Error(`Duplicate operationId ${operation.operationId}`);
      }
      operationIds.add(operation.operationId);
    }
  }

  assertLocalReferences(document, document);
}

function assertLocalReferences(value: unknown, document: JsonObject): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      assertLocalReferences(item, document);
    }
    return;
  }
  if (!isObject(value)) {
    return;
  }

  if (typeof value.$ref === "string" && value.$ref.startsWith("#/")) {
    let target: unknown = document;
    for (const rawPart of value.$ref.slice(2).split("/")) {
      const part = rawPart.replaceAll("~1", "/").replaceAll("~0", "~");
      target = isObject(target) ? target[part] : undefined;
    }
    if (target === undefined) {
      throw new Error(`Unresolved OpenAPI reference ${value.$ref}`);
    }
  }

  for (const child of Object.values(value)) {
    assertLocalReferences(child, document);
  }
}
