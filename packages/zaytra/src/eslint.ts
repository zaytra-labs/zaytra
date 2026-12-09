import tsParser from "@typescript-eslint/parser";
import type { ESLint, Linter, Rule } from "eslint";

/** Decorators that make a class a NestJS provider: its constructor resolves DI. */
const PROVIDER_DECORATORS = new Set([
  "Injectable",
  "Controller",
  "Resolver",
  "Catch",
  "WebSocketGateway",
  "Processor",
  "Module",
]);

interface DecoratorNode {
  readonly expression: { type: string; name?: string; callee?: { type: string; name?: string } };
}

interface DecoratedNode {
  readonly decorators?: readonly DecoratorNode[];
}

function decoratorName(decorator: DecoratorNode): string | undefined {
  const { expression } = decorator;
  if (expression.type === "Identifier") {
    return expression.name;
  }
  if (expression.type === "CallExpression" && expression.callee?.type === "Identifier") {
    return expression.callee.name;
  }
  return undefined;
}

/**
 * D14: services are built by esbuild without `design:paramtypes`, so a constructor parameter of a
 * provider without `@Inject(...)` silently receives `undefined`. The rule requires an explicit `@Inject`
 * (or an `Inject*` decorator) on every constructor parameter of such a class.
 */
export const explicitInjectRule: Rule.RuleModule = {
  meta: {
    type: "problem",
    docs: { description: "Require @Inject on every constructor parameter of a NestJS provider" },
    messages: {
      missingInject:
        "Constructor parameter of a NestJS provider must use @Inject(...): the build emits no decorator metadata.",
    },
    schema: [],
  },
  create(context) {
    return {
      "ClassDeclaration, ClassExpression"(node: Rule.Node) {
        const decorators = (node as unknown as DecoratedNode).decorators ?? [];
        if (
          !decorators.some((decorator) => PROVIDER_DECORATORS.has(decoratorName(decorator) ?? ""))
        ) {
          return;
        }
        const body = (node as unknown as { body: { body: Rule.Node[] } }).body.body;
        const constructor = body.find(
          (member) => member.type === "MethodDefinition" && member.kind === "constructor",
        ) as unknown as { value: { params: Rule.Node[] } } | undefined;
        for (const param of constructor?.value.params ?? []) {
          const paramDecorators = (param as unknown as DecoratedNode).decorators ?? [];
          if (
            !paramDecorators.some((decorator) => decoratorName(decorator)?.startsWith("Inject"))
          ) {
            context.report({ node: param, messageId: "missingInject" });
          }
        }
      },
    };
  },
};

export const zaytraPlugin: ESLint.Plugin = {
  meta: { name: "zaytra" },
  rules: { "explicit-inject": explicitInjectRule },
};

/**
 * ESLint flat config for a client project: imports only via `zaytra/*`, DBOS only from
 * `zaytra/dbos`, explicit `@Inject` in providers and event publishing via `emitEvent`.
 */
const config: Linter.Config[] = [
  {
    files: ["**/*.ts", "**/*.tsx", "**/*.mts"],
    ignores: ["**/dist/**", "**/generated/**", ".zaytra/**"],
    languageOptions: { parser: tsParser as Linter.Parser },
    plugins: { zaytra: zaytraPlugin },
    rules: {
      "zaytra/explicit-inject": "error",
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@dbos-inc/*"],
              message:
                "Import DBOS from zaytra/dbos: a direct import creates a second DBOS instance.",
            },
            {
              group: ["zaytra/dist", "zaytra/dist/*", "zaytra/package.json"],
              message: "Import zaytra only through its public subpath exports.",
            },
            {
              group: ["@zaytra/*", "!@zaytra/cli"],
              message: "Internal @zaytra packages are not public; use zaytra/* subpath exports.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.property.name='runWorkflow'][arguments.0.value='events.emit']",
          message: "Publish events through emitEvent from zaytra/runtime.",
        },
      ],
    },
  },
];

export default config;
