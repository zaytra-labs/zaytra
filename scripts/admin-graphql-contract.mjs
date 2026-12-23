import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import {
  Kind,
  TypeInfo,
  buildASTSchema,
  buildSchema,
  extendSchema,
  getNamedType,
  parse,
  print,
  validate,
  visit,
  visitWithTypeInfo,
} from "graphql";

const read = (file) => readFileSync(file, "utf8");
const { roots, nested, migration, connections } = JSON.parse(
  read("scripts/admin-graphql-contract.json"),
);
const document = parse(read("infra/federation/supergraph-admin.graphql"));
const schema = buildASTSchema(document, { assumeValidSDL: true });
const definitions = new Map(
  document.definitions.filter((d) => d.name).map((d) => [d.name.value, d]),
);
const names = (fields) => fields.map((f) => f.name.value);
const shape = (name) => definitions.get(name).fields.map((f) => f.name.value + ":" + print(f.type));
const args = (field) =>
  field.arguments
    .map(
      (a) =>
        a.name.value + ":" + print(a.type) + (a.defaultValue ? "=" + print(a.defaultValue) : ""),
    )
    .join(", ");
const graphs = {
  apps: "APPS_ADMIN",
  smtp: "APPS_ZAYTRA_SMTP_ADMIN",
  audit: "AUDIT_ADMIN",
  billing: "BILLING_ADMIN",
  iam: "IAM_ADMIN",
  operations: "OPERATIONS_ADMIN",
  media: "MEDIA_ADMIN",
  notifications: "NOTIFICATIONS_ADMIN",
};

function contract(path, field, entry) {
  assert.ok(entry, "Unregistered field " + path);
  assert.equal(args(field), entry.args, path);
  assert.equal(print(field.type), entry.type, path);
}

for (const [root, count] of [
  ["Query", 27],
  ["Mutation", 29],
]) {
  const fields = definitions.get(root).fields;
  assert.equal(fields.length, count, root);
  const expected = Object.keys(roots).filter((key) => key.startsWith(root + "."));
  assert.deepEqual(
    names(fields)
      .map((name) => root + "." + name)
      .sort(),
    expected.sort(),
    root,
  );
  for (const field of fields) {
    const key = root + "." + field.name.value;
    const entry = roots[key];
    contract(key, field, entry);
    assert.match(field.name.value, /^[a-z][a-zA-Z0-9]*$/);
    assert.doesNotMatch(field.name.value, /(?:Query|Mutation)$/);
    assert.doesNotMatch(print(field.type), /(?:Query|Mutation)!?$/);
    assert.ok(entry.access && graphs[entry.owner], key);
    const owners = field.directives
      .filter((d) => d.name.value === "join__field")
      .map((d) => d.arguments.find((arg) => arg.name.value === "graph")?.value.value);
    assert.deepEqual(owners, [graphs[entry.owner]], key);
    assert.ok(!field.directives.some((d) => d.name.value === "deprecated"), key);
  }
}
for (const [key, entry] of Object.entries(nested)) {
  const [type, field] = key.split(".");
  contract(
    key,
    definitions.get(type).fields.find((f) => f.name.value === field),
    entry,
  );
}
assert.equal(Object.keys(migration).length, 75);
assert.equal(Object.values(migration).filter((item) => !item.target).length, 20);
assert.equal(Object.values(migration).filter((item) => item.consumers.length).length, 51);
assert.deepEqual(shape("ApplicationAuthProtocolUrls"), [
  "issuer:String!",
  "tokenUrl:String!",
  "jwksUrl:String!",
  "revocationUrl:String!",
  "providerCallbackUrls:[ApplicationAuthProviderCallbackUrl!]!",
]);
assert.deepEqual(names(definitions.get("ApplicationOAuthClientOperationAction").values), [
  "UPDATE",
  "SET_ENABLED",
  "ROTATE_SECRET",
]);
for (const name of [
  "AuthTokenPayload",
  "UserSignUpInput",
  "UserSignInInput",
  "UserTokenRefreshInput",
  "SessionRevokeInput",
]) {
  assert.ok(!definitions.has(name), name + " belongs to the platform account API");
}
for (const field of [
  "headlessEnabled",
  "postLogoutRedirectUris",
  "skipConsent",
  "enableEndSession",
]) {
  assert.ok(!names(definitions.get("ApplicationOAuthClient").fields).includes(field), field);
}
assert.deepEqual(names(definitions.get("ApplicationOAuthClientType").values), ["CONFIDENTIAL"]);
assert.ok(shape("ApplicationAuthUpdateInput").includes("redirectUris:[String!]"));
assert.ok(shape("ApplicationOperationResult").includes("clientSecret:String"));
assert.deepEqual(shape("OrganizationLookupInput"), ["id:ID", "name:String"]);
assert.deepEqual(shape("FileCreateInput"), [
  "upload:FileUploadInput",
  "external:FileCreateExternalInput",
]);
assert.deepEqual(shape("PageInfo"), [
  "hasNextPage:Boolean!",
  "hasPreviousPage:Boolean!",
  "startCursor:String",
  "endCursor:String",
]);
assert.deepEqual(names(definitions.get("SortDirection").values), ["asc", "desc"]);
const seenConnections = new Set();
const pagination = ["first", "after", "last", "before"];
for (const [type, def] of definitions) {
  if (def.kind !== Kind.OBJECT_TYPE_DEFINITION) continue;
  for (const field of def.fields) {
    if (!/Connection!?$/.test(print(field.type))) continue;
    const key = type + "." + field.name.value;
    contract(key, field, connections[key]);
    seenConnections.add(key);
    const connection = print(field.type).replace(/!$/, "");
    const entity = connection.slice(0, -"Connection".length);
    const edge = entity + "Edge";
    assert.deepEqual(
      shape(connection),
      [
        ...(connection === "AuditActivityConnection" ? ["canComment:Boolean!"] : []),
        "edges:[" + edge + "!]!",
        "pageInfo:PageInfo!",
        "totalCount:Int!",
      ],
      key,
    );
    assert.deepEqual(names(definitions.get(edge).fields), ["node", "cursor"], edge);
    assert.match(shape(edge)[0], /^node:\w+!$/);
    assert.equal(shape(edge)[1], "cursor:String!");
    const expected = [
      ...(key === "Query.projects"
        ? ["organizationId"]
        : key === "Query.auditActivityLog"
          ? ["entityId"]
          : []),
      ...pagination,
    ];
    const declared = names(field.arguments);
    if (declared.includes("where")) expected.push("where");
    if (declared.includes("orderBy")) {
      expected.push("orderBy");
      assert.deepEqual(shape(entity + "OrderByInput"), [
        "field:" + entity + "OrderField!",
        "direction:SortDirection!",
      ]);
      assert.ok(definitions.get(entity + "OrderField").values.length);
    }
    if (key === "Query.files") expected.push("state");
    assert.deepEqual(declared, expected, key);
    assert.ok(connections[key].defaultOrder && connections[key].maximum > 0);
  }
}
assert.equal(seenConnections.size, 14);
assert.deepEqual([...seenConnections].sort(), Object.keys(connections).sort());

// Resolve imports and re-exports of gql documents statically. Never execute a client module.
const tracked = execFileSync(
  "git",
  [
    "ls-files",
    "-z",
    "--",
    "admin/src",
    "apps/zaytra-smtp",
    "e2e/queries",
    "e2e/fixtures",
    "e2e/tests",
    "scripts/smoke-client-project.mjs",
  ],
  { encoding: "utf8", maxBuffer: 8 << 20 },
)
  .split("\0")
  .filter((file) => file && !/\/generated\/|\.test\.[jt]sx?$/.test(file));
const sources = tracked.filter(
  (file) => /\.[jt]sx?$|\.mjs$/.test(file) && !file.endsWith("/graphql/types.ts"),
);
const program = ts.createProgram(sources, {
  target: ts.ScriptTarget.Latest,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  baseUrl: process.cwd(),
  paths: { "@/*": ["admin/src/*"] },
  allowJs: true,
  jsx: ts.JsxEmit.Preserve,
  noEmit: true,
  types: [],
  skipLibCheck: true,
});
const checker = program.getTypeChecker();
function expand(template, nested = new Set()) {
  if (ts.isNoSubstitutionTemplateLiteral(template)) return template.text;
  let text = template.head.text;
  for (const { expression, literal } of template.templateSpans) {
    let symbol = checker.getSymbolAtLocation(expression);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    const init = symbol?.valueDeclaration?.initializer;
    assert.ok(
      init && ts.isTaggedTemplateExpression(init) && !nested.has(init),
      "Unresolved gql fragment " + expression.getText(),
    );
    text += "\n" + expand(init.template, new Set([...nested, init])) + "\n" + literal.text;
  }
  return text;
}

const consumers = { Admin: new Set(), E2E: new Set(), Smoke: new Set() };
const example = read(
  "packages/cli/templates/units/service/src/api/graphql-admin/schema/__name__.graphql.tmpl",
)
  .replaceAll("{{nameCamel}}", "example")
  .replaceAll("{{name}}", "example");
const smokeSchema = extendSchema(
  schema,
  parse(
    example.replace(/extend schema @link[^\n]+/, "").replace("type Query", "extend type Query"),
  ),
);
// The mock merchant fixture has its own schema and independent checkout contract.
const billingSchema = buildSchema(
  read("examples/billing/services/billing/src/api/graphql-admin/schema/billing.graphql").replace(
    /extend schema @link[^\n]+/,
    "",
  ),
);
// The operator console calls the Ops API instead of the Admin supergraph.
const operatorSchema = buildSchema(
  [
    "type Query",
    "type Mutation",
    ...[
      "services/iam/src/api/graphql-ops/schema/operator.graphql",
      "services/operations/src/api/graphql-ops/schema/limits.graphql",
      "services/billing/src/api/graphql-ops/schema/billing.graphql",
    ].map((file) => read(file).replace(/^type (Query|Mutation) /gm, "extend type $1 ")),
  ].join("\n"),
);
const isOperatorConsole = (file) =>
  file.startsWith("admin/src/domains/ops/") || file === "admin/src/domains/billing/operator.tsx";
function checkDocument(text, file, constant) {
  const scope = file.startsWith("scripts/") ? "Smoke" : file.startsWith("e2e/") ? "E2E" : "Admin";
  const active = isOperatorConsole(file)
    ? operatorSchema
    : scope === "Smoke"
      ? smokeSchema
      : file === "e2e/tests/services/iam/browser/billing.spec.ts"
        ? billingSchema
        : schema;
  const parsed = parse(text);
  // graphql-tag deduplicates identical fragment imports, e.g. FileRefFields.
  const definitions = [...new Map(parsed.definitions.map((node) => [print(node), node])).values()];
  const operations = definitions.filter((d) => d.kind === Kind.OPERATION_DEFINITION);
  if (!operations.length) return;
  if (!file.endsWith(".gql")) assert.equal(operations.length, 1, file);
  const op = operations[0];
  for (const operation of operations) assert.match(operation.name?.value ?? "", /^[A-Z]\w*$/, file);
  if (constant)
    assert.ok(constant.endsWith("_" + op.operation.toUpperCase()), file + " " + constant);
  const doc = { ...parsed, definitions };
  const errors = validate(active, doc);
  assert.equal(
    errors.length,
    0,
    file + " " + op.name.value + "\n" + errors.map((e) => e.message).join("\n"),
  );
  const info = new TypeInfo(active);
  visit(
    doc,
    visitWithTypeInfo(info, {
      Field(node) {
        const field = info.getFieldDef();
        const parent = info.getParentType();
        const name = parent.name + "." + field.name;
        consumers[scope].add(name);
        if (field.name === "edges") {
          const selected = node.selectionSet.selections
            .filter((s) => s.kind === Kind.FIELD)
            .map((s) => s.name.value);
          if (selected.includes("cursor") && selected.includes("node"))
            assert.ok(selected.indexOf("node") < selected.indexOf("cursor"), file);
        }
        if (!getNamedType(field.type).name.endsWith("Connection")) return;
        const keys = names(node.arguments);
        const positions = keys.map((arg) => field.args.findIndex((a) => a.name === arg));
        assert.deepEqual(
          positions,
          [...positions].sort((a, b) => a - b),
          file + " " + name,
        );
        assert.ok(
          keys.includes("first") || keys.includes("last"),
          file + " missing page size on " + name,
        );
        const literal = (name) =>
          node.arguments.find((a) => a.name.value === name && a.value.kind === Kind.INT)?.value
            .value;
        for (const arg of ["first", "last"]) {
          const size = literal(arg);
          if (size !== undefined)
            assert.ok(+size > 0 && +size <= connections[name].maximum, file + " " + name);
        }
        assert.ok(
          !(literal("first") && (keys.includes("before") || keys.includes("last"))) &&
            !(literal("last") && keys.includes("after")),
          file + " " + name,
        );
      },
    }),
  );
}
const billingOperations = parse(read("admin/src/domains/billing/graphql/account.graphql"));
assert.deepEqual(validate(schema, billingOperations), []);
for (const file of tracked.filter((file) => file.endsWith(".gql"))) checkDocument(read(file), file);
for (const file of sources) {
  const source = program.getSourceFile(path.resolve(file));
  function scan(node) {
    if (ts.isTaggedTemplateExpression(node) && node.tag.getText(source) === "gql") {
      const owner = ts.isVariableDeclaration(node.parent)
        ? node.parent.name.getText(source)
        : undefined;
      checkDocument(expand(node.template), file, owner);
      return;
    }
    if (!file.startsWith("admin/")) {
      if (ts.isStringLiteralLike(node) && /^\s*(query|mutation)\s+\w+\s*[({]/.test(node.text))
        checkDocument(node.text, file);
      if (ts.isTemplateExpression(node) && /^\s*query SmokeStatus/.test(node.head.text)) {
        checkDocument(node.head.text + "exampleStatus" + node.templateSpans[0].literal.text, file);
      }
    }
    ts.forEachChild(node, scan);
  }
  scan(source);
}
for (const [oldName, { target, consumers: usedBy }] of Object.entries(migration)) {
  if (!target) assert.deepEqual(usedBy, [], oldName);
  else assert.ok(roots[target] || nested[target], oldName);
  for (const client of usedBy) {
    assert.ok(
      consumers[client].has(target),
      client + " has no replacement document for " + oldName,
    );
  }
}
console.log("Admin GraphQL contract and document coverage passed.");
