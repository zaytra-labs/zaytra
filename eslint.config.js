import tsParser from "@typescript-eslint/parser";
import graphqlPlugin from "@graphql-eslint/eslint-plugin";
import { noDuplicateTypesInSubgraph } from "./infra/federation/eslint-rules/no-duplicate-types-in-subgraph.js";

export default [
  {
    files: ["services/**/*.ts", "packages/**/*.ts"],
    ignores: ["**/generated/**", "**/dist/**"],
    languageOptions: { parser: tsParser },
    // Inline directives in TS sources target oxlint rules that ESLint does not load.
    linterOptions: { noInlineConfig: true },
  },
  {
    files: ["services/**/*.ts", "apps/**/*.ts"],
    ignores: ["**/generated/**", "**/dist/**"],
    languageOptions: { parser: tsParser },
    // Inline directives in TS sources target oxlint rules that ESLint does not load.
    linterOptions: { noInlineConfig: true },
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.property.name='runWorkflow'][arguments.0.value='events.emit']",
          message:
            "Publish events through emitEvent or emitPlatformEvent from @zaytra/service-runtime.",
        },
      ],
    },
  },
  {
    // Checks what the broker facade does with the raw call that an App can make.
    files: ["services/apps/src/runtime/AppBrokerFacadeFactory.spec.ts"],
    rules: { "no-restricted-syntax": "off" },
  },
  {
    files: ["services/**/*.graphql", "apps/**/*.graphql"],
    languageOptions: {
      parser: graphqlPlugin.parser,
    },
    plugins: {
      "@graphql-eslint": graphqlPlugin,
      "@zaytra/graphql": {
        rules: {
          "no-duplicate-types-in-subgraph": noDuplicateTypesInSubgraph,
        },
      },
    },
    rules: {
      "@graphql-eslint/unique-type-names": "error",
      "@zaytra/graphql/no-duplicate-types-in-subgraph": "error",
    },
  },
];
