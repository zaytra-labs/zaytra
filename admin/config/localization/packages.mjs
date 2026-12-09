import ts from "typescript";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scopePath } from "./scopes.mjs";

export const adminRoot = fileURLToPath(new URL("../../", import.meta.url));
const require = createRequire(new URL("../../package.json", import.meta.url));
export function readJson(path) {
  const source = readFileSync(path, "utf8");
  const ast = ts.parseJsonText(path, source);
  function visit(node) {
    if (ts.isObjectLiteralExpression(node)) {
      const keys = new Set();
      for (const property of node.properties) {
        const key = property.name?.text;
        if (keys.has(key)) {
          throw new Error(`Duplicate JSON key ${key} in ${path}`);
        }
        keys.add(key);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return JSON.parse(source);
}

export function resolveLocalePackages() {
  const dependencies = readJson(resolve(adminRoot, "package.json")).dependencies;
  const names = [
    ...new Set([
      "@zaytra/admin-locale-en",
      "@zaytra/admin-locale-de",
      ...(process.env.ADMIN_LOCALE_PACKAGES ?? "")
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean),
    ]),
  ];
  const locales = new Map();
  for (const name of names) {
    if (!/^@zaytra\/admin-locale-[a-zA-Z0-9-]+$/.test(name)) {
      throw new Error(`Invalid Admin locale package: ${name}`);
    }
    // Read local dependencies from their source, avoiding stale package-manager copies.
    const dependency = dependencies[name];
    const localDependency = dependency?.match(/^(?:file|portal):(.*)$/);
    const root = localDependency
      ? resolve(adminRoot, localDependency[1])
      : dirname(require.resolve(`${name}/manifest`));
    const manifest = readJson(resolve(root, "manifest.json"));
    if (
      !manifest.locale ||
      Intl.getCanonicalLocales(manifest.locale)[0] !== manifest.locale ||
      typeof manifest.name !== "string" ||
      !manifest.name ||
      !["ltr", "rtl"].includes(manifest.direction) ||
      !Array.isArray(manifest.scopes)
    ) {
      throw new Error(`Invalid manifest: ${name}`);
    }
    if (locales.has(manifest.locale)) {
      throw new Error(`Duplicate Admin locale: ${manifest.locale}`);
    }
    const catalogs = new Map();
    for (const scope of manifest.scopes) {
      if (
        typeof scope !== "string" ||
        !/^(?:[a-z][a-z0-9-]*|app:[a-z][a-z0-9-]*)$/.test(scope) ||
        catalogs.has(scope)
      ) {
        throw new Error(`Invalid or duplicate scope in ${name}: ${scope}`);
      }
      const path = resolve(root, `messages/${scopePath(scope)}.json`);
      const importPath = localDependency ? path : `${name}/messages/${scopePath(scope)}`;
      catalogs.set(scope, { messages: readJson(path), importPath });
    }
    locales.set(manifest.locale, { manifest, catalogs });
  }
  if (!locales.has("en")) {
    throw new Error("English Admin locale is required");
  }
  return locales;
}
