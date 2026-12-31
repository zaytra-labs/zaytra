import { readFile, writeFile } from "node:fs/promises";
import { format, resolveConfig } from "prettier";
import { generate } from "@graphql-codegen/cli";
await generate(
  {
    schema: ".zaytra/build/supergraph-admin.graphql",
    documents: "e2e/queries/**/*.gql",
    generates: {
      "e2e/codegen/graphql.ts": {
        plugins: ["typescript", "typescript-operations", "typed-document-node"],
        config: {
          onlyOperationTypes: true,
          useTypeImports: true,
          defaultScalarType: "unknown",
          scalars: {
            Email: "string",
            DateTime: "string",
            CalendarDate: "string",
            LocalDateTime: "string",
            BigInt: "string",
            URL: "string",
          },
        },
      },
    },
  },
  true,
);

const output = "e2e/codegen/graphql.ts";
await writeFile(
  output,
  await format(await readFile(output, "utf8"), {
    ...(await resolveConfig(output)),
    filepath: output,
  }),
);
