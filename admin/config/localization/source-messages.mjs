import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { scopeForFile, scopeForId } from "./scopes.mjs";

export function sourceFiles(root) {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "generated" ? [] : sourceFiles(path);
    }
    return /\.tsx?$/.test(path) && !/\.(test|spec)\.tsx?$/.test(path) ? [path] : [];
  });
}

export function readSource(file) {
  const source = readFileSync(file, "utf8");
  return { source, ast: ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true) };
}

export function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

export function collectMessages(root) {
  const messages = new Map();
  for (const file of sourceFiles(root)) {
    const { source, ast } = readSource(file);
    const path = relative(root, file).replaceAll("\\", "/");
    walk(ast, (node) => {
      if (!ts.isStringLiteralLike(node)) {
        return;
      }
      const id = node.text;
      const parent = node.parent;
      const descriptor =
        ts.isPropertyAssignment(parent) &&
        parent.name.getText(ast) === "id" &&
        ts.isCallExpression(parent.parent.parent) &&
        /(?:formatMessage|defineMessage)$/.test(parent.parent.parent.expression.getText(ast));
      const formatted =
        ts.isJsxAttribute(parent) &&
        parent.name.getText(ast) === "id" &&
        parent.parent.parent.tagName?.getText(ast) === "FormattedMessage";
      // Stable IDs also occur in labels, configuration maps and error dictionaries.
      if (!descriptor && !formatted && (!id.startsWith("admin.") || id.endsWith("."))) {
        return;
      }
      let defaultMessage;
      if (ts.isPropertyAssignment(parent) && parent.name.getText(ast) === "id") {
        const property = parent.parent.properties?.find(
          (item) => ts.isPropertyAssignment(item) && item.name.getText(ast) === "defaultMessage",
        );
        if (property && ts.isStringLiteralLike(property.initializer)) {
          defaultMessage = property.initializer.text;
        }
      }
      if (ts.isJsxAttribute(parent) && parent.name.getText(ast) === "id") {
        const property = parent.parent.properties.find(
          (item) => ts.isJsxAttribute(item) && item.name.getText(ast) === "defaultMessage",
        );
        if (property?.initializer && ts.isStringLiteralLike(property.initializer)) {
          defaultMessage = property.initializer.text;
        }
      }
      const explicit = source.match(/\bintlScope\s*[:=]\s*["']([^"']+)["']/)?.[1];
      const scope = explicit ?? scopeForId(id);
      // Paths must be recognized as well; an ID prefix must not silently mask an ambiguous source.
      scopeForFile(path, source);
      const previous = messages.get(id);
      if (previous && previous.scope !== scope) {
        throw new Error(`Conflicting owners for ${id}: ${previous.file}, ${path}`);
      }
      if (
        previous?.defaultMessage &&
        defaultMessage &&
        previous.defaultMessage !== defaultMessage
      ) {
        throw new Error(`Conflicting defaultMessage for ${id}`);
      }
      messages.set(id, {
        scope,
        file: path,
        defaultMessage: defaultMessage ?? previous?.defaultMessage,
      });
    });
  }
  return messages;
}
