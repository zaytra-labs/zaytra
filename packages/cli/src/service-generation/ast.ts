import ts from "typescript";
import { readFileSync } from "node:fs";

export function parse(file: string): ts.SourceFile {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const diagnostics = (source as ts.SourceFile & { parseDiagnostics: ts.Diagnostic[] })
    .parseDiagnostics;
  if (diagnostics.length) {
    fail(source, ts.flattenDiagnosticMessageText(diagnostics[0]!.messageText, "\n"));
  }
  return source;
}
export function fail(node: ts.Node, message: string): never {
  const source = node.getSourceFile();
  const { line, character } = source.getLineAndCharacterOfPosition(node.getStart());
  throw new Error(`${source.fileName}:${line + 1}:${character + 1}: ${message}`);
}
export function unwrap(node: ts.Expression): ts.Expression {
  while (
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isTypeAssertionExpression(node)
  ) {
    node = node.expression;
  }
  return node;
}
/**
 * Properties of an object literal. Without `dataKeys` all properties must be explicit `key: value`. With
 * `dataKeys` only those keys are read this way: the other properties may be methods, shorthands
 * and anything else, the CLI does not read them. Spread is always forbidden: it can hide a declaration key.
 */
export function properties(
  node: ts.Expression,
  dataKeys?: ReadonlySet<string>,
): Map<string, ts.Expression> {
  node = unwrap(node);
  if (!ts.isObjectLiteralExpression(node)) {
    fail(node, "Expected an object literal");
  }
  const result = new Map<string, ts.Expression>();
  for (const prop of node.properties) {
    if (ts.isSpreadAssignment(prop)) {
      fail(prop, "Spread is not supported here: it can hide declaration fields");
    }
    const name =
      prop.name && !ts.isComputedPropertyName(prop.name)
        ? prop.name.getText().replace(/^["']|["']$/g, "")
        : undefined;
    if (!ts.isPropertyAssignment(prop) || name === undefined) {
      if (dataKeys && name !== undefined && !dataKeys.has(name)) {
        continue;
      }
      fail(
        prop,
        name !== undefined && dataKeys
          ? `${name} is read by zaytra codegen and must be written as ${name}: <literal>`
          : "Only explicit literal properties are supported (no spreads or shorthand)",
      );
    }
    if (dataKeys && !dataKeys.has(name)) {
      continue;
    }
    if (result.has(name)) {
      fail(prop, `Duplicate property ${name}`);
    }
    result.set(name, prop.initializer);
  }
  return result;
}
/** No evaluation, imports, constant folding or execution of service modules. */
export function literal(node: ts.Expression): any {
  node = unwrap(node);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isNumericLiteral(node)) {
    return Number(node.text);
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) {
    return true;
  }
  if (node.kind === ts.SyntaxKind.FalseKeyword) {
    return false;
  }
  if (node.kind === ts.SyntaxKind.NullKeyword) {
    return null;
  }
  if (
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(node.operand)
  ) {
    return -Number(node.operand.text);
  }
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.map((item) => literal(item));
  }
  if (ts.isObjectLiteralExpression(node)) {
    return Object.fromEntries([...properties(node)].map(([key, value]) => [key, literal(value)]));
  }
  return fail(
    node,
    "Declaration values must be literals; expressions, references and closures are forbidden",
  );
}
export function defaultOptions(
  source: ts.SourceFile,
  dataKeys: ReadonlySet<string>,
): Map<string, ts.Expression> {
  const assignment = source.statements.find(ts.isExportAssignment);
  if (!assignment || assignment.isExportEquals) {
    fail(source, "Expected default export of defineServiceOptions({...}) or an object literal");
  }
  const expression = unwrap(assignment.expression);
  if (ts.isCallExpression(expression)) {
    if (
      expression.expression.getText() !== "defineServiceOptions" ||
      expression.arguments.length !== 1
    ) {
      fail(expression, "Expected defineServiceOptions({...})");
    }
    return properties(expression.arguments[0]!, dataKeys);
  }
  return properties(expression, dataKeys);
}
export function exported(node: ts.ClassDeclaration): boolean {
  return (
    !!node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) &&
    !node.modifiers?.some((m) => m.kind === ts.SyntaxKind.AbstractKeyword)
  );
}
export function decoratorName(
  expression: ts.Expression,
  source: ts.SourceFile,
): string | undefined {
  const modules = new Set([
    "@zaytra/service-runtime",
    "@zaytra/workflow-runtime",
    "@zaytra/rbac",
    "zaytra/runtime",
    "zaytra/workflow",
    "zaytra/rbac",
  ]);
  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      !modules.has(statement.moduleSpecifier.text)
    ) {
      continue;
    }
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings) && ts.isIdentifier(expression)) {
      const binding = bindings.elements.find((e) => e.name.text === expression.text);
      if (binding) {
        return (binding.propertyName ?? binding.name).text;
      }
    }
    if (
      bindings &&
      ts.isNamespaceImport(bindings) &&
      ts.isPropertyAccessExpression(expression) &&
      expression.expression.getText() === bindings.name.text
    ) {
      return expression.name.text;
    }
  }
  return undefined;
}
