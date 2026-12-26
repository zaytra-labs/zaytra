import { staticDeclarationSchema } from "./validation.js";
import ts from "typescript";
import { existsSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import {
  resolveWorkflowQueue,
  validateWorkflowPartition,
  serviceSourceFiles,
  serviceSourceHash,
  type ServiceDeclaration,
  type WorkflowDeclaration,
} from "@zaytra/service-config";
import type { ProjectUnit } from "../project-units.js";
import {
  decoratorName,
  defaultOptions,
  exported,
  fail,
  literal,
  parse,
  properties,
  unwrap,
} from "./ast.js";

export interface Component {
  file: string;
  name: string;
  exportedName: string;
  key: string;
}
export interface Analysis {
  declaration: ServiceDeclaration<string>;
  hash: string;
  externalSdl: string[];
  components: Record<
    "repositories" | "actions" | "handlers" | "schedules" | "loaders" | "resolvers",
    Component[]
  >;
  workflows: (Component & { workflow: string })[];
  models: string[];
  options: boolean;
  dynamic: boolean;
}
export function isGeneratedService(unit: ProjectUnit): boolean {
  return (
    unit.kind === "service" &&
    (existsSync(join(unit.path, "src/service.ts")) ||
      !existsSync(join(unit.path, "src/runtime.ts")))
  );
}
function checkFactories(options: Map<string, ts.Expression>): void {
  const node = options.get("services");
  if (!node) {
    return;
  }
  const factories = new Map(
    [...properties(node)].map(([name, value]) => {
      value = unwrap(value);
      if (
        !ts.isCallExpression(value) ||
        value.expression.getText() !== "service" ||
        value.arguments.length !== 1
      ) {
        fail(value, "Expected service({...}) factory");
      }
      const fields = properties(value.arguments[0]!, FACTORY_DATA_KEYS);
      return [
        name,
        {
          phase: fields.has("phase") ? literal(fields.get("phase")!) : "domain",
          roles: fields.has("roles") ? literal(fields.get("roles")!) : "all",
          dependencies: fields.has("dependsOn") ? literal(fields.get("dependsOn")!) : [],
          node: value,
        },
      ] as const;
    }),
  );
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(name: string) {
    const factory = factories.get(name)!;
    if (visiting.has(name)) {
      fail(factory.node, `Service dependency cycle: ${[...visiting, name].join(" -> ")}`);
    }
    if (visited.has(name)) {
      return;
    }
    if (
      !["infra", "domain"].includes(factory.phase) ||
      !Array.isArray(factory.dependencies) ||
      factory.dependencies.some((d: unknown) => typeof d !== "string")
    ) {
      fail(factory.node, "Invalid factory phase or dependsOn");
    }
    visiting.add(name);
    for (const dependency of factory.dependencies) {
      const target = factories.get(dependency);
      if (!target) {
        fail(factory.node, `Unknown service dependency ${dependency}`);
      }
      if (factory.phase === "infra" && target.phase === "domain") {
        fail(factory.node, `Infra service ${name} cannot depend on domain service ${dependency}`);
      }
      if (!rolesCover(target.roles, factory.roles)) {
        fail(
          factory.node,
          `Service ${name} runs in roles where its dependency ${dependency} is not created`,
        );
      }
      visit(dependency);
    }
    visiting.delete(name);
    visited.add(name);
  }
  for (const name of factories.keys()) {
    visit(name);
  }
}
const ALL_ROLES = ["api", "worker", "scheduler"];
function rolesOf(roles: unknown): string[] {
  if (roles === "all") {
    return ALL_ROLES;
  }
  if (!Array.isArray(roles) || roles.some((role) => !ALL_ROLES.includes(role))) {
    throw new Error(`Invalid service factory roles ${JSON.stringify(roles)}`);
  }
  return roles;
}
/** A dependency must be created in every role where the dependent factory is created. */
function rolesCover(dependency: unknown, dependent: unknown): boolean {
  const available = rolesOf(dependency);
  return rolesOf(dependent).every((role) => available.includes(role));
}
const declarationKeys = [
  "roles",
  "groups",
  "queues",
  "dependencies",
  "contributions",
  "migrations",
] as const;
/** `service.ts` keys that the CLI reads statically; the rest may be any code. */
const OPTION_DATA_KEYS: ReadonlySet<string> = new Set([...declarationKeys, "services", "graphql"]);
const FACTORY_DATA_KEYS: ReadonlySet<string> = new Set(["phase", "dependsOn", "roles"]);
const workflowKeys = new Set([
  "execution",
  "queue",
  "group",
  "partition",
  "authorization",
  "serviceAccess",
  "partitionDiscriminatorPath",
  "waitsFor",
  "configName",
  "idempotencyStrategy",
  "compensationRetryPolicy",
  "onCompensationExhausted",
]);
const policyKeys = new Set([
  "resource",
  "action",
  "actionRule",
  "organizationPath",
  "projectPath",
  "subjectPath",
  "domain",
]);
export function analyzeService(unit: ProjectUnit): Analysis {
  const root = join(unit.path, "src");
  const optionsFile = join(root, "service.ts");
  const options = existsSync(optionsFile)
    ? defaultOptions(parse(optionsFile), OPTION_DATA_KEYS)
    : new Map<string, ts.Expression>();
  checkFactories(options);
  const declaration: ServiceDeclaration<string> = {
    service: unit.name,
    roles: ["api", "worker", "scheduler"],
    groups: [],
    queues: [],
    workflows: [],
  };
  for (const key of declarationKeys) {
    if (options.has(key)) {
      Object.assign(declaration, { [key]: literal(options.get(key)!) });
    }
  }
  staticDeclarationSchema.parse(declaration);
  let externalSdl: string[] = [];
  const graphql = options.get("graphql");
  if (graphql) {
    const admin = properties(graphql, new Set(["admin", "ops"])).get("admin");
    const external = admin && properties(admin, new Set(["externalSdl"])).get("externalSdl");
    if (external) {
      const files = literal(external);
      if (!Array.isArray(files) || files.some((file) => typeof file !== "string")) {
        fail(external, "externalSdl must be a literal string array, relative to src/service.ts");
      }
      externalSdl = files.map((file: string) => resolve(root, file));
      for (const file of externalSdl) {
        if (!existsSync(file)) {
          fail(external, `External SDL not found: ${file}`);
        }
      }
    }
  }
  const result: Analysis = {
    declaration,
    hash: serviceSourceHash(root, externalSdl),
    externalSdl,
    components: {
      repositories: [],
      actions: [],
      handlers: [],
      schedules: [],
      loaders: [],
      resolvers: [],
    },
    workflows: [],
    models: [],
    options: existsSync(optionsFile),
    dynamic: existsSync(join(root, "declaration.dynamic.ts")),
  };
  const names = new Set<string>();
  for (const file of serviceSourceFiles(root).filter((f) => f.endsWith(".ts"))) {
    const path = relative(root, file).replaceAll("\\", "/");
    if (path.startsWith("repositories/models/") || path.startsWith("models/")) {
      result.models.push(file);
      continue;
    }
    const source = parse(file);
    for (const statement of source.statements) {
      if (!ts.isClassDeclaration(statement)) {
        continue;
      }
      const methods = statement.members.filter(ts.isMethodDeclaration);
      for (const method of methods) {
        const decorators = (ts.getDecorators(method) ?? []).flatMap((decorator) =>
          ts.isCallExpression(decorator.expression)
            ? [
                {
                  call: decorator.expression,
                  name: decoratorName(decorator.expression.expression, source),
                },
              ]
            : [],
        );
        const workflows = decorators.filter((d) => d.name === "Workflow");
        if (!workflows.length) {
          if (method.name.getText() === "run" && extendsServiceWorkflow(statement)) {
            fail(
              method,
              "Service workflow run() needs @Workflow imported from zaytra/runtime or zaytra/workflow",
            );
          }
          continue;
        }
        for (const decorator of ts.getDecorators(method) ?? []) {
          const expression = decorator.expression;
          const name = ts.isCallExpression(expression)
            ? decoratorName(expression.expression, source)
            : undefined;
          if (name !== "Workflow" && name !== "Policy") {
            fail(
              decorator,
              "Workflow run() accepts only @Workflow and @Policy({...}) imported from zaytra/runtime; " +
                "other or re-exported decorators cannot be read into the declaration",
            );
          }
        }
        if (
          workflows.length !== 1 ||
          method.name.getText() !== "run" ||
          !statement.name ||
          !exported(statement)
        ) {
          fail(method, "Workflow must decorate run() of a named, exported, concrete class");
        }
        const call = workflows[0]!.call;
        if (call.arguments.length < 1 || call.arguments.length > 2) {
          fail(call, "Workflow expects a literal name and optional options");
        }
        const shortName = literal(call.arguments[0]!);
        if (typeof shortName !== "string" || !shortName) {
          fail(call, "Workflow name must be a nonempty string");
        }
        const name = shortName.includes(".") ? shortName : `${unit.name}.${shortName}`;
        if (!name.startsWith(`${unit.name}.`) || names.has(name)) {
          fail(call, `Duplicate or foreign workflow name ${name}`);
        }
        names.add(name);
        const metadata = call.arguments[1] ? literal(call.arguments[1]) : {};
        if (!metadata || Array.isArray(metadata) || typeof metadata !== "object") {
          fail(call, "Workflow options must be an object literal");
        }
        for (const key of Object.keys(metadata)) {
          if (!workflowKeys.has(key)) {
            fail(call, `Unknown workflow option ${key}`);
          }
        }
        const policies = decorators
          .filter((d) => d.name === "Policy")
          .map(({ call }) => {
            if (call.arguments.length !== 1) {
              fail(call, "Workflow Policy expects one literal object");
            }
            const policy = literal(call.arguments[0]!);
            if (!policy || typeof policy !== "object" || Array.isArray(policy)) {
              fail(call, "Policy must be an object literal");
            }
            for (const key of Object.keys(policy)) {
              if (!policyKeys.has(key) || typeof policy[key] !== "string") {
                fail(call, `Invalid policy field ${key}`);
              }
            }
            if (!policy.resource || (!policy.action && !policy.actionRule)) {
              fail(call, "Policy requires resource and action or actionRule");
            }
            return policy;
          });
        const execution = metadata.execution ?? (metadata.queue ? "queued" : "direct");
        const common = {
          name,
          className: statement.name.text,
          policies,
          ...Object.fromEntries(
            ["configName", "idempotencyStrategy", "waitsFor", "authorization", "serviceAccess"]
              .filter((k) => metadata[k] !== undefined)
              .map((k) => [k, metadata[k]]),
          ),
        };
        let workflow: WorkflowDeclaration;
        if (execution === "direct") {
          if (
            metadata.queue ||
            metadata.partition ||
            metadata.partitionDiscriminatorPath ||
            (metadata.group && metadata.group !== "api")
          ) {
            fail(call, `Direct workflow ${name} cannot declare a queue, partition or worker group`);
          }
          workflow = { ...common, execution, group: "api" };
        } else if (execution === "queued") {
          if (typeof metadata.queue !== "string") {
            fail(call, `Queued workflow ${name} requires a queue`);
          }
          const queue = resolveWorkflowQueue(declaration, metadata.queue);
          workflow = {
            ...common,
            execution: "queued",
            group: metadata.group ?? queue.group,
            queue: metadata.queue,
            ...Object.fromEntries(
              ["partition", "partitionDiscriminatorPath"]
                .filter((k) => metadata[k] !== undefined)
                .map((k) => [k, metadata[k]]),
            ),
          };
          try {
            validateWorkflowPartition(unit.name, workflow, queue);
          } catch (error) {
            fail(call, `${name}: ${(error as Error).message}`);
          }
        } else {
          fail(call, `Invalid workflow execution ${execution}`);
        }
        (declaration.workflows as WorkflowDeclaration[]).push(workflow);
        result.workflows.push({ ...component(statement, file), workflow: name });
      }
      if (!statement.name || !exported(statement)) {
        continue;
      }
      const kind = Object.keys(result.components).find(
        (kind) =>
          path.startsWith(`${kind}/`) ||
          (kind === "resolvers" && path.startsWith("api/graphql-admin/resolvers/")),
      ) as keyof Analysis["components"] | undefined;
      if (!kind) {
        continue;
      }
      const entry = component(statement, file);
      if (result.components[kind].some((c) => c.key === entry.key)) {
        fail(statement, `Duplicate ${kind} key ${entry.key}`);
      }
      result.components[kind].push(entry);
    }
  }
  if (!options.has("groups")) {
    declaration.groups = [
      ...new Set([
        ...declaration.queues.map((q) => q.group),
        ...declaration.workflows.filter((w) => w.execution === "queued").map((w) => w.group),
      ]),
    ];
  }
  if (new Set(declaration.queues.map((q) => q.name)).size !== declaration.queues.length) {
    throw new Error(`${unit.name}: duplicate queue`);
  }
  for (const workflow of declaration.workflows) {
    if (workflow.execution === "queued" && !declaration.groups.includes(workflow.group)) {
      throw new Error(`${workflow.name}: undeclared group ${workflow.group}`);
    }
  }
  staticDeclarationSchema.parse(declaration);
  return result;
}
const WORKFLOW_BASES = new Set(["ServiceWorkflow", "ServiceAggregateUpdateWorkflow"]);
function extendsServiceWorkflow(node: ts.ClassDeclaration): boolean {
  return !!node.heritageClauses?.some(
    (clause) =>
      clause.token === ts.SyntaxKind.ExtendsKeyword &&
      clause.types.some((type) => {
        const expression = type.expression;
        const name = ts.isPropertyAccessExpression(expression)
          ? expression.name.text
          : expression.getText();
        return WORKFLOW_BASES.has(name);
      }),
  );
}
function component(node: ts.ClassDeclaration, file: string): Component {
  const name = node.name!.text;
  const key = name.replace(/(Repository|Loader|Resolver)$/, "");
  return {
    file,
    name,
    exportedName: node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)
      ? "default"
      : name,
    key: key[0]!.toLowerCase() + key.slice(1),
  };
}
