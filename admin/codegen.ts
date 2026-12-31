import { CodegenConfig } from "@graphql-codegen/cli";

const scalars = {
  ID: { input: "string", output: "string" },
  String: { input: "string", output: "string" },
  Boolean: { input: "boolean", output: "boolean" },
  Int: { input: "number", output: "number" },
  Float: { input: "number", output: "number" },
  JSON: { input: "Record<string, unknown>", output: "Record<string, unknown>" },
  Date: { input: "string", output: "string" },
  DateTime: { input: "string", output: "string" },
  CalendarDate: "string",
  LocalDateTime: "string",
  Timestamp: { input: "string", output: "string" },
  Email: { input: "string", output: "string" },
  BigInt: { input: "string", output: "string" },
  Decimal: { input: "string", output: "string" },
  URL: { input: "string", output: "string" },
  Upload: { input: "File", output: "File" },
  TransportOptions: { input: "unknown", output: "unknown" },
};

const config: CodegenConfig = {
  overwrite: true,
  // documents: ['src/**/*.graphql', 'src/**/*.gql'],
  generates: {
    "src/domains/billing/graphql/generated.ts": {
      schema: "../services/billing/src/api/graphql-admin/schema/billing.graphql",
      documents: "src/domains/billing/graphql/*.graphql",
      plugins: ["typescript", "typescript-operations", "typed-document-node"],
      config: { scalars, enumsAsTypes: true },
    },
    // Schema types of the Ops API, which the operator console calls instead of the Admin supergraph.
    "src/graphql/ops-types.ts": {
      schema: [
        "../services/iam/src/api/graphql-ops/schema/operator.graphql",
        "../services/operations/src/api/graphql-ops/schema/limits.graphql",
        "../services/billing/src/api/graphql-ops/schema/billing.graphql",
      ],
      plugins: ["typescript"],
      config: {
        typesPrefix: "Ops",
        enumPrefix: false,
        enumsAsTypes: true,
        scalars,
        skipTypename: false,
        avoidOptionals: false,
        maybeValue: "T | null",
      },
    },
    "src/graphql/types.ts": {
      schema: "../infra/federation/supergraph-admin.graphql",
      plugins: ["typescript"],
      config: {
        typesPrefix: "Api",
        enumPrefix: false,
        scalars,
        skipTypename: false,
        avoidOptionals: false,
        maybeValue: "T | null",
      },
    },
  },
};

export default config;
