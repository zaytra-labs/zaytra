import ts from "typescript";
import { parse, TYPE } from "@formatjs/icu-messageformat-parser";
import { resolve } from "node:path";
import { collectMessages, sourceFiles, readSource, walk } from "./source-messages.mjs";
import { scopeForId } from "./scopes.mjs";

function signature(message) {
  const args = new Map();
  function visit(elements) {
    for (const element of elements) {
      if (element.type === TYPE.literal || element.type === TYPE.pound) {
        continue;
      }
      const kind =
        element.type === TYPE.plural
          ? `plural:${element.pluralType}:${element.offset}`
          : String(element.type);
      const kinds = args.get(element.value) ?? new Set();
      kinds.add(kind);
      args.set(element.value, kinds);
      if (element.options) {
        Object.values(element.options).forEach((option) => visit(option.value));
      }
      if (element.children) {
        visit(element.children);
      }
    }
  }
  visit(parse(message));
  return JSON.stringify([...args].sort().map(([key, kinds]) => [key, [...kinds].sort()]));
}

function modalScopePresets(adminRoot) {
  const { ast } = readSource(resolve(adminRoot, "src/layouts/modals/registry/scope-presets.ts"));
  const presets = new Map();
  walk(ast, (node) => {
    if (!ts.isVariableDeclaration(node) || node.name.getText(ast) !== "MODAL_SCOPE_PRESETS") {
      return;
    }
    let value = node.initializer;
    while (value && (ts.isAsExpression(value) || ts.isSatisfiesExpression(value))) {
      value = value.expression;
    }
    if (!value || !ts.isObjectLiteralExpression(value)) {
      throw new Error("Modal scope presets must be a static object");
    }
    for (const property of value.properties) {
      if (
        !ts.isPropertyAssignment(property) ||
        !ts.isArrayLiteralExpression(property.initializer)
      ) {
        throw new Error("Modal scope presets must contain static arrays");
      }
      presets.set(property.name.getText(ast), property.initializer.elements);
    }
  });
  return presets;
}

export function validateLocales(locales, adminRoot) {
  const usages = collectMessages(resolve(adminRoot, "src"));
  const errors = [];
  const english = locales.get("en");
  for (const scope of ["core", "navigation"]) {
    if (!english.catalogs.has(scope)) {
      throw new Error(`Missing English scope: ${scope}`);
    }
  }
  const owners = new Map();
  const signatures = new Map();
  for (const [locale, { catalogs }] of locales) {
    const seen = new Set();
    for (const [scope, { messages }] of catalogs) {
      if (!english.catalogs.has(scope)) {
        throw new Error(`Unknown scope ${locale}/${scope}`);
      }
      if (!messages || typeof messages !== "object" || Array.isArray(messages)) {
        throw new Error(`Invalid catalog ${locale}/${scope}`);
      }
      for (const [id, message] of Object.entries(messages)) {
        if (/\.[a-f0-9]{7}$/.test(id)) {
          throw new Error(`Hashed development message ID: ${id}`);
        }
        if (seen.has(id)) {
          throw new Error(`Duplicate message ${locale}/${id}`);
        }
        seen.add(id);
        if (typeof message !== "string") {
          throw new Error(`Invalid message ${locale}/${id}`);
        }
        if (locale === "en") {
          if ((usages.get(id)?.scope ?? scopeForId(id)) !== scope) {
            throw new Error(`Incorrect owner ${scope} for ${id}`);
          }
          owners.set(id, scope);
          try {
            signatures.set(id, signature(message));
          } catch (error) {
            errors.push(`Invalid ICU ${id}: ${message} (${error.message})`);
          }
        } else {
          if (owners.get(id) !== scope) {
            throw new Error(`Unknown or misplaced message ${locale}/${scope}/${id}`);
          }
          if (signatures.get(id) !== signature(message)) {
            throw new Error(`ICU signature mismatch ${locale}/${id}`);
          }
        }
      }
    }
  }
  if (errors.length) {
    throw new Error(errors.join("\n"));
  }
  for (const [id, usage] of usages) {
    if (owners.get(id) !== usage.scope) {
      throw new Error(`Missing English message or incorrect owner: ${id} (${usage.file})`);
    }
  }
  const presets = modalScopePresets(adminRoot);
  for (const file of sourceFiles(resolve(adminRoot, "src"))) {
    if (!file.includes("/domains/")) {
      continue;
    }
    const { ast } = readSource(file);
    const importsPresets = ast.statements.some(
      (node) =>
        ts.isImportDeclaration(node) &&
        ts.isStringLiteral(node.moduleSpecifier) &&
        node.moduleSpecifier.text === "@/layouts/modals/registry/scope-presets" &&
        node.importClause?.namedBindings &&
        ts.isNamedImports(node.importClause.namedBindings) &&
        node.importClause.namedBindings.elements.some(
          (item) => item.name.text === "MODAL_SCOPE_PRESETS" && !item.propertyName,
        ),
    );
    walk(ast, (node) => {
      if (ts.isCallExpression(node) && node.expression.getText(ast) === "registerModule") {
        const config = node.arguments[0];
        if (
          !config ||
          !ts.isObjectLiteralExpression(config) ||
          !config.properties.some(
            (p) => ts.isPropertyAssignment(p) && p.name.getText(ast) === "localization",
          )
        ) {
          throw new Error(`Missing module localization in ${file}`);
        }
      }
      if (!ts.isPropertyAssignment(node) || node.name.getText(ast) !== "localization") {
        return;
      }
      if (!ts.isObjectLiteralExpression(node.initializer)) {
        throw new Error(`Localization must be explicit in ${file}`);
      }
      const scopes = node.initializer.properties.find(
        (p) => ts.isPropertyAssignment(p) && p.name.getText(ast) === "scopes",
      );
      if (!scopes || !ts.isArrayLiteralExpression(scopes.initializer)) {
        throw new Error(`Missing static scopes in ${file}`);
      }
      const resolvedScopes = scopes.initializer.elements.flatMap((scope) => {
        if (
          importsPresets &&
          ts.isSpreadElement(scope) &&
          ts.isPropertyAccessExpression(scope.expression) &&
          ts.isIdentifier(scope.expression.expression) &&
          scope.expression.expression.text === "MODAL_SCOPE_PRESETS"
        ) {
          const preset = presets.get(scope.expression.name.text);
          if (preset) {
            return preset;
          }
        }
        return [scope];
      });
      for (const scope of resolvedScopes) {
        if (!ts.isStringLiteral(scope) || !english.catalogs.has(scope.text)) {
          throw new Error(`Unknown localization scope ${scope.getText(ast)} in ${file}`);
        }
      }
    });
  }
}
