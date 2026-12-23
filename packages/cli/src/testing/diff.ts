import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { parse } from "graphql";
import ts from "typescript";
import { changedFiles, gitSnapshot } from "../specs/changes.js";
import { decoratorName, literal, exported } from "../service-generation/ast.js";
import {
  ADMIN_SCHEMA_DIR,
  APP_MANIFEST_FILE,
  SERVICE_DECLARATION,
  SERVICE_ENTRY,
} from "../unit-conventions.js";
import { appOperations, nestWorkflows } from "./declarations.js";
import {
  graphqlOperations,
  httpOperations,
  isInternalOnlyWorkflow,
  scheduleOperations,
} from "./surface.js";
import type { SurfaceManifest, SurfaceOperation } from "./types.js";

export function operationKey(op: Pick<SurfaceOperation, "unitKind" | "unitName" | "id">) {
  return [op.unitKind, op.unitName, op.id].join(":");
}

// Compare identities in the changed part of the tree, including deletions for file moves.
// Git objects are read as data. No checkout or execution of historical modules.
export function baseChanges(root: string, base: string) {
  const revision = execFileSync("git", ["merge-base", "--", base, "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  const tree = gitSnapshot(root, revision);
  const paths = new Set(tree.files);
  const changed = new Set([...changedFiles(root, { base: revision }), ...changedFiles(root)]);
  return { tree, paths, changed };
}

export function baseOperations(
  root: string,
  diff: ReturnType<typeof baseChanges>,
  manifest: SurfaceManifest,
  includeInternal = false,
) {
  const { tree, paths, changed } = diff;
  const operations = new Set<string>();
  for (const path of changed) {
    if (!paths.has(path)) {
      continue;
    }
    const match = path.match(/^(apps|services)\/([^/]+)\/(.+)$/);
    if (!match) {
      continue;
    }
    const [, bucket, unitName, local] = match as [string, string, string, string];
    const unitKind = bucket === "apps" ? ("app" as const) : ("service" as const);
    const prefix = bucket + "/" + unitName + "/";
    const unit = { name: unitName, kind: unitKind, path: join(root, prefix) };
    if (!manifest.units.some((u) => u.kind === unitKind && u.name === unitName)) {
      continue;
    }
    const file = join(root, path);
    const add = (id: string) => operations.add(operationKey({ unitKind, unitName, id }));
    const read = () => tree.read(path);
    const admin = local.startsWith(ADMIN_SCHEMA_DIR + "/");
    if ((admin || local.startsWith("src/api/graphql-ops/schema/")) && local.endsWith(".graphql")) {
      for (const op of graphqlOperations(root, unit, admin ? "admin" : "ops", [
        { file, document: parse(read()) },
      ])) {
        add(op.id);
      }
    } else if (/^(docs|src\/api)\/.*\.openapi\.ya?ml$/.test(local)) {
      for (const op of httpOperations(root, unit, [file], read)) {
        add(op.id);
      }
    } else if (unitKind === "app" && local === APP_MANIFEST_FILE) {
      const app = appOperations(file, read());
      for (const name of app.workflows) {
        add("apps." + unitName + "." + name);
      }
      for (const cap of app.capabilities) {
        for (const name of cap.operations) {
          add("app:" + unitName + ":" + cap.key + "." + name);
        }
      }
    } else if (
      unitKind === "service" &&
      local.startsWith("src/") &&
      local.endsWith(".ts") &&
      !/(\.(test|spec|d)\.ts$|\/(__tests__|generated|__generated__)\/)/.test(local)
    ) {
      const content = read();
      for (const op of scheduleOperations(root, unit, new Set(), [file], () => content)) {
        add(op.id);
      }
      if (local === SERVICE_DECLARATION) {
        for (const wf of nestWorkflows(file, content)) {
          if (includeInternal || !isInternalOnlyWorkflow(wf)) {
            add(wf.name);
          }
        }
      } else if (!paths.has(prefix + SERVICE_ENTRY) || paths.has(prefix + "src/service.ts")) {
        const sf = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
        for (const statement of sf.statements) {
          if (!ts.isClassDeclaration(statement) || !statement.name || !exported(statement)) {
            continue;
          }
          if (local.startsWith("src/schedules/")) {
            const name = statement.name.text;
            add("schedule:" + unitName + "." + name[0]!.toLowerCase() + name.slice(1));
          }
          for (const member of statement.members) {
            if (!ts.isMethodDeclaration(member)) {
              continue;
            }
            for (const decorator of ts.getDecorators(member) ?? []) {
              const call = decorator.expression;
              if (!ts.isCallExpression(call) || decoratorName(call.expression, sf) !== "Workflow") {
                continue;
              }
              const name = String(literal(call.arguments[0]!));
              const id = name.includes(".") ? name : unitName + "." + name;
              const options = call.arguments[1] ? literal(call.arguments[1]) : {};
              if (includeInternal || !isInternalOnlyWorkflow({ ...options, name: id })) {
                add(id);
              }
            }
          }
        }
      }
    }
  }
  return { changed, paths, operations };
}
