import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isMap, isScalar, isSeq, parseDocument, YAMLMap, YAMLSeq, type Document } from "yaml";

/**
 * Unit registration in the project's `zaytra.yml`. The file is edited as a YAML document, so
 * comments, anchors and merge keys (`<<: *db_default`) are preserved.
 */
export const PROJECT_CONFIG_FILE = "zaytra.yml";

/** Client service ports start above the platform range (10000–10099). */
const FIRST_PROJECT_PORT = 10100;
/** Anchor of the shared DB parameters in the project template. */
const DB_ANCHOR = "db_default";

function load(root: string): Document {
  const document = parseDocument(readFileSync(join(root, PROJECT_CONFIG_FILE), "utf8"), {
    merge: true,
  });
  if (document.errors.length > 0) {
    throw new Error(`${PROJECT_CONFIG_FILE}: ${document.errors[0]!.message}`);
  }
  return document;
}

function save(root: string, document: Document): void {
  writeFileSync(join(root, PROJECT_CONFIG_FILE), document.toString({ lineWidth: 0 }));
}

function mapAt(document: Document, path: readonly string[]): YAMLMap {
  const node = document.getIn(path, true);
  if (node === undefined) {
    const created = new YAMLMap();
    document.setIn(path, created);
    return created;
  }
  if (!isMap(node)) {
    throw new Error(`${PROJECT_CONFIG_FILE}: ${path.join(".")} must be a mapping`);
  }
  return node;
}

/** All port numbers in the document: `port`, `*_port` keys and values in `ports`. */
function usedPorts(document: Document): Set<number> {
  const ports = new Set<number>();
  const visit = (node: unknown, inPorts: boolean) => {
    if (isMap(node)) {
      for (const pair of node.items) {
        const key = isScalar(pair.key) ? String(pair.key.value) : "";
        if (isScalar(pair.value) && typeof pair.value.value === "number") {
          if (inPorts || key === "port" || key.endsWith("_port")) {
            ports.add(pair.value.value);
          }
        } else {
          visit(pair.value, key === "ports");
        }
      }
    } else if (isSeq(node)) {
      node.items.forEach((item) => visit(item, false));
    }
  };
  visit(document.contents, false);
  return ports;
}

function nextPort(document: Document): number {
  const used = usedPorts(document);
  let port = FIRST_PROJECT_PORT;
  while (used.has(port)) {
    port += 1;
  }
  return port;
}

function anchoredNode(document: Document, anchor: string): unknown {
  let found: unknown;
  const visit = (node: unknown) => {
    if (found || !node || typeof node !== "object") {
      return;
    }
    if ((node as { anchor?: string }).anchor === anchor) {
      found = node;
      return;
    }
    if (isMap(node)) {
      node.items.forEach((pair) => visit(pair.value));
    } else if (isSeq(node)) {
      node.items.forEach(visit);
    }
  };
  visit(document.contents);
  return found;
}

/** Runtime the service is added to: explicit or `global.runtime`. */
function targetRuntime(document: Document, runtime?: string): string {
  const name = runtime ?? document.getIn(["global", "runtime"]);
  if (typeof name !== "string") {
    throw new Error(`${PROJECT_CONFIG_FILE}: global.runtime is not set; pass --runtime`);
  }
  if (!isMap(document.getIn(["runtimes", name], true))) {
    throw new Error(`${PROJECT_CONFIG_FILE}: runtime "${name}" is not declared in runtimes`);
  }
  return name;
}

export interface ServiceRegistration {
  readonly runtime: string;
  readonly port?: number;
}

/**
 * Adds `services.<name>` (admin subgraph port and DB via the shared anchor) and the service name to the
 * runtime list. Registering again is an error: the settings of an existing service are not overwritten.
 */
export function registerService(
  root: string,
  name: string,
  options: { runtime?: string; adminGraphql: boolean },
): ServiceRegistration {
  const document = load(root);
  const services = mapAt(document, ["services"]);
  if (services.has(name)) {
    throw new Error(`${PROJECT_CONFIG_FILE}: services.${name} already exists`);
  }
  const runtime = targetRuntime(document, options.runtime);
  const entry = new YAMLMap();
  const port = options.adminGraphql ? nextPort(document) : undefined;
  if (port !== undefined) {
    entry.set("ports", document.createNode({ admin_graphql: port }));
  }
  const db = new YAMLMap();
  const anchor = anchoredNode(document, DB_ANCHOR);
  if (anchor) {
    db.set(document.createNode("<<"), document.createAlias(anchor as never, DB_ANCHOR));
  }
  entry.set("db", db);
  services.set(name, entry);

  const list = document.getIn(["runtimes", runtime, "services"], true);
  if (isSeq(list)) {
    if (!list.items.some((item) => isScalar(item) && item.value === name)) {
      list.add(document.createNode(name));
    }
  } else {
    const created = new YAMLSeq();
    created.add(document.createNode(name));
    document.setIn(["runtimes", runtime, "services"], created);
  }
  save(root, document);
  return { runtime, ...(port !== undefined ? { port } : {}) };
}

/** Enables a project App: `services.apps.applications.<code>.enabled`. */
export function registerApp(root: string, code: string): void {
  const document = load(root);
  const applications = mapAt(document, ["services", "apps", "applications"]);
  if (applications.has(code)) {
    throw new Error(`${PROJECT_CONFIG_FILE}: services.apps.applications.${code} already exists`);
  }
  applications.set(code, document.createNode({ enabled: true }));
  save(root, document);
}
