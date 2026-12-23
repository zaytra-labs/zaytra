import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { globSync } from "glob";
import ts from "typescript";
import { E2E_DIR, E2E_IGNORE, E2E_TEST_MATCH, UNIT_TEST_MATCH } from "../e2e-conventions.js";
import { classifyE2eTestPath, type KnownUnits } from "./layout.js";
import type { ScannedTestCase, ScannedTestFile, TestLayer } from "./types.js";

const SCENARIO_ID_PATTERN = /(?<!zaytra:)\bSC-[a-z0-9]{4}\b/g;

function unwrap(node: ts.Expression): ts.Expression {
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isAssertionExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node)
  ) {
    node = node.expression;
  }
  return node;
}

function callName(node: ts.Expression): string {
  const expression = unwrap(node);
  if (ts.isIdentifier(expression)) {
    return expression.text;
  }
  if (ts.isPropertyAccessExpression(expression)) {
    return `${callName(expression.expression)}.${expression.name.text}`;
  }
  return "";
}

function optionValue(node: ts.Expression, key: string): ts.Expression | undefined {
  const target = unwrap(node);
  if (!ts.isObjectLiteralExpression(target)) {
    return undefined;
  }
  for (const property of target.properties) {
    if (
      ts.isPropertyAssignment(property) &&
      (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
      property.name.text === key
    ) {
      return unwrap(property.initializer);
    }
  }
  return undefined;
}

// Evaluate only literal table entries. Never execute expressions from a project.
type Bindings = ReadonlyMap<string, string | boolean | number>;

function primitive(node: ts.Expression, bindings: Bindings) {
  const expr = unwrap(node);
  if (ts.isStringLiteralLike(expr)) {
    return expr.text;
  }
  if (ts.isNumericLiteral(expr)) {
    return Number(expr.text);
  }
  if (expr.kind === ts.SyntaxKind.TrueKeyword) {
    return true;
  }
  if (expr.kind === ts.SyntaxKind.FalseKeyword) {
    return false;
  }
  if (ts.isIdentifier(expr)) {
    return bindings.get(expr.text);
  }
  return undefined;
}

function literalRows(loop: ts.ForOfStatement, bindings: Bindings): Bindings[] | undefined {
  const init = loop.initializer;
  if (!ts.isVariableDeclarationList(init) || !(init.flags & ts.NodeFlags.Const)) {
    return;
  }
  const name = init.declarations[0]?.name;
  if (!name) {
    return;
  }
  const expr = unwrap(loop.expression);
  const rows: Bindings[] = [];
  if (ts.isIdentifier(name) && ts.isArrayLiteralExpression(expr)) {
    for (const element of expr.elements) {
      const value = primitive(element, bindings);
      if (value === undefined) {
        return;
      }
      rows.push(new Map(bindings).set(name.text, value));
    }
    return rows;
  }
  if (
    !ts.isArrayBindingPattern(name) ||
    !ts.isCallExpression(expr) ||
    callName(expr.expression) !== "Object.entries" ||
    expr.arguments.length !== 1
  ) {
    return;
  }
  const obj = unwrap(expr.arguments[0]!);
  if (!ts.isObjectLiteralExpression(obj)) {
    return;
  }
  const [key, value] = name.elements;
  if (!key || !ts.isBindingElement(key) || !ts.isIdentifier(key.name) || key.dotDotDotToken) {
    return;
  }
  for (const prop of obj.properties) {
    if (
      !ts.isPropertyAssignment(prop) ||
      !(ts.isIdentifier(prop.name) || ts.isStringLiteralLike(prop.name))
    ) {
      return;
    }
    const row = new Map(bindings).set(key.name.text, prop.name.text);
    if (value && ts.isBindingElement(value) && ts.isIdentifier(value.name)) {
      const item = primitive(prop.initializer, bindings);
      if (item === undefined) {
        return;
      }
      row.set(value.name.text, item);
    }
    rows.push(row);
  }
  return rows;
}

function extractStringLiterals(node: ts.Expression | undefined, bindings: Bindings): string[] {
  if (!node) {
    return [];
  }
  const target = unwrap(node);
  const literal = primitive(target, bindings);
  if (typeof literal === "string") {
    return [literal];
  }
  if (ts.isConditionalExpression(target)) {
    const condition = primitive(target.condition, bindings);
    if (condition !== undefined) {
      return extractStringLiterals(condition ? target.whenTrue : target.whenFalse, bindings);
    }
  }
  if (ts.isTemplateExpression(target)) {
    return [
      target.head.text +
        target.templateSpans
          .map((span) => String(primitive(span.expression, bindings) ?? "_") + span.literal.text)
          .join(""),
    ];
  }
  if (ts.isArrayLiteralExpression(target)) {
    return target.elements.flatMap((element) =>
      ts.isExpression(element) ? extractStringLiterals(element, bindings) : [],
    );
  }
  return [];
}

export function extractScenarioIds(texts: readonly string[]): string[] {
  const found = new Set<string>();
  for (const text of texts) {
    for (const match of text.matchAll(SCENARIO_ID_PATTERN)) {
      found.add(match[0]);
    }
  }
  return [...found].toSorted();
}

function hasSkipOptions(options: ts.ObjectLiteralExpression): boolean {
  for (const key of ["skip", "todo"]) {
    const value = optionValue(options, key);
    if (value && (value.kind === ts.SyntaxKind.TrueKeyword || ts.isStringLiteralLike(value))) {
      return true;
    }
  }
  const annotation = optionValue(options, "annotation");
  if (!annotation) {
    return false;
  }
  const entries = ts.isArrayLiteralExpression(annotation) ? annotation.elements : [annotation];
  return entries.some((entry) => {
    if (!ts.isExpression(entry)) {
      return false;
    }
    const type = optionValue(entry, "type");
    return type && ts.isStringLiteralLike(type) && (type.text === "skip" || type.text === "fixme");
  });
}

function skipsScope(body: ts.SourceFile | ts.ConciseBody): boolean {
  function isModifier(expression: ts.Expression): boolean {
    const call = unwrap(expression);
    if (!ts.isCallExpression(call)) {
      return false;
    }
    const name = callName(call.expression);
    if (name !== "test.skip" && name !== "test.fixme") {
      return false;
    }
    return (
      call.arguments.length === 0 || unwrap(call.arguments[0]!).kind === ts.SyntaxKind.TrueKeyword
    );
  }
  if (ts.isSourceFile(body) || ts.isBlock(body)) {
    return body.statements.some(
      (statement) => ts.isExpressionStatement(statement) && isModifier(statement.expression),
    );
  }
  return isModifier(body);
}

interface ExtractedMetadata {
  readonly scenarios: string[];
  readonly surfaces: string[];
  readonly aspects: string[];
  readonly tags: string[];
  readonly title?: string;
}

function extractOptionsMetadata(
  options: ts.ObjectLiteralExpression,
  bindings: Bindings,
): ExtractedMetadata {
  const scenarios = new Set<string>();
  const surfaces = new Set<string>();
  const aspects = new Set<string>();
  const tags = new Set<string>();

  for (const id of extractScenarioIds(
    ["sc", "scenarios", "scenario", "title", "tag"].flatMap((key) =>
      extractStringLiterals(optionValue(options, key), bindings),
    ),
  )) {
    scenarios.add(id);
  }

  for (const key of [
    "surface",
    "surfaces",
    "workflow",
    "workflows",
    "schedule",
    "schedules",
    "http",
  ]) {
    for (const value of extractStringLiterals(optionValue(options, key), bindings)) {
      surfaces.add(value);
    }
  }

  for (const key of ["aspect", "aspects", "kind"]) {
    for (const value of extractStringLiterals(optionValue(options, key), bindings)) {
      aspects.add(value);
    }
  }

  for (const value of extractStringLiterals(optionValue(options, "tag"), bindings)) {
    tags.add(value);
  }

  const annotation = optionValue(options, "annotation");
  if (annotation) {
    const entries = ts.isArrayLiteralExpression(annotation) ? annotation.elements : [annotation];
    for (const entry of entries) {
      if (!ts.isExpression(entry)) {
        continue;
      }
      const typeNode = optionValue(entry, "type");
      const descNode = optionValue(entry, "description");
      const type = typeNode && ts.isStringLiteralLike(typeNode) ? typeNode.text : undefined;
      const desc = extractStringLiterals(descNode, bindings)[0];
      if (!type || !desc) {
        continue;
      }
      if (
        type === "surface" ||
        type === "zaytra:surface" ||
        type === "operation" ||
        type === "zaytra:operation" ||
        type === "workflow" ||
        type === "zaytra:workflow" ||
        type === "schedule" ||
        type === "zaytra:schedule" ||
        type === "http" ||
        type === "zaytra:http"
      ) {
        surfaces.add(desc);
      } else if (type === "aspect" || type === "zaytra:aspect") {
        aspects.add(desc);
      } else if (type === "sc" || type === "zaytra:sc") {
        for (const id of extractScenarioIds([desc])) {
          scenarios.add(id);
        }
      }
    }
  }

  const titleNode = optionValue(options, "title");
  const title = extractStringLiterals(titleNode, bindings)[0];

  return {
    scenarios: [...scenarios].toSorted(),
    surfaces: [...surfaces].toSorted(),
    aspects: [...aspects].toSorted(),
    tags: [...tags].toSorted(),
    title,
  };
}

/** Parses one test file via TypeScript AST and returns active test cases and surface metadata. */
export function scanTestFile(
  absolutePath: string,
  relativePath: string,
  layer: TestLayer,
  knownUnits?: KnownUnits,
): ScannedTestFile {
  return scanTestSource(
    readFileSync(absolutePath, "utf8"),
    absolutePath,
    relativePath,
    layer,
    knownUnits,
  );
}

export function scanTestSource(
  source: string,
  absolutePath: string,
  relativePath: string,
  layer: TestLayer,
  knownUnits?: KnownUnits,
): ScannedTestFile {
  const sf = ts.createSourceFile(absolutePath, source, ts.ScriptTarget.Latest);
  const layout = layer === "e2e" ? classifyE2eTestPath(relativePath, knownUnits) : undefined;
  const declaredSurfaces = new Set<string>();
  const tests: ScannedTestCase[] = [];
  let skippedCount = 0;

  if (skipsScope(sf)) {
    return {
      path: relativePath.replaceAll("\\", "/"),
      layer,
      layout,
      declaredSurfaces: [],
      tests: [],
      skippedCount: 1,
    };
  }

  function visit(
    node: ts.Node,
    context: {
      testContext?: string;
      inTest?: boolean;
      bindings: Bindings;
      inheritedAspects: readonly string[];
      inheritedScenarios: readonly string[];
      inheritedSurfaces: readonly string[];
      inheritedTags: readonly string[];
    },
  ): void {
    if (ts.isForOfStatement(node) && !context.testContext && !context.inTest) {
      const rows = literalRows(node, context.bindings);
      if (rows) {
        for (const bindings of rows) {
          visit(node.statement, { ...context, bindings });
        }
        return;
      }
    }
    if (ts.isCallExpression(node)) {
      const callee = unwrap(node.expression);
      const name = callName(ts.isCallExpression(callee) ? callee.expression : callee);

      if (
        /^(?:xdescribe|xit|xtest)$/.test(name) ||
        /^(?:test|it|describe|suite|zaytraTest|describeSurface)\.(?:\w+\.)*(?:skip|fixme|todo)(?:\.each)?$/.test(
          name,
        )
      ) {
        skippedCount += 1;
        return;
      }

      const isZaytraTest = /^zaytraTest(?:\.(?:only|each|concurrent|serial))*$/.test(name);
      const isDescribeSurface = /^describeSurface(?:\.(?:only|each|parallel|serial))*$/.test(name);
      const isTest =
        isZaytraTest ||
        /^(?:it|test)(?:\.(?:only|each|concurrent|serial))*$/.test(name) ||
        (context.testContext !== undefined && name === `${context.testContext}.test`);
      const isGroup =
        isDescribeSurface ||
        /^(?:test\.describe|describe|suite)(?:\.(?:only|each|parallel|serial))*$/.test(name);

      if (isTest || isGroup) {
        const args = node.arguments.map(unwrap);
        const [first, second] = args;
        let options: ts.ObjectLiteralExpression | undefined;
        if (first && ts.isObjectLiteralExpression(first)) {
          options = first;
        } else if (second && ts.isObjectLiteralExpression(second)) {
          options = second;
        }

        if (options && hasSkipOptions(options)) {
          skippedCount += 1;
          return;
        }

        const last = args.at(-1);
        const callback =
          last && (ts.isArrowFunction(last) || ts.isFunctionExpression(last)) ? last : undefined;
        if (callback && skipsScope(callback.body)) {
          skippedCount += 1;
          return;
        }

        const meta: ExtractedMetadata = options
          ? extractOptionsMetadata(options, context.bindings)
          : { scenarios: [], surfaces: [], aspects: [], tags: [] };

        for (const surface of meta.surfaces) {
          declaredSurfaces.add(surface);
        }

        const combinedSurfaces = [
          ...new Set([...context.inheritedSurfaces, ...meta.surfaces]),
        ].toSorted();
        const combinedTags = [...new Set([...context.inheritedTags, ...meta.tags])].toSorted();

        const aspects = [...new Set([...context.inheritedAspects, ...meta.aspects])].toSorted();
        const inheritedScenarios = [
          ...new Set([...context.inheritedScenarios, ...meta.scenarios]),
        ].toSorted();
        if (isTest && args.length >= 2) {
          const titleLiterals = extractStringLiterals(first, context.bindings);
          const prefix =
            isZaytraTest && options
              ? extractStringLiterals(optionValue(options, "sc"), context.bindings)
              : [];
          const title = [...prefix, titleLiterals[0] ?? meta.title ?? "(unnamed test)"]
            .join(" ")
            .trim();
          const scenarios = [
            ...new Set([...inheritedScenarios, ...extractScenarioIds(titleLiterals)]),
          ].toSorted();

          // Standard test(title, options, fn) requires 3 args when second is an object.
          const validStandardTest =
            isZaytraTest || !(second && ts.isObjectLiteralExpression(second) && args.length < 3);
          if (validStandardTest) {
            const empty =
              callback &&
              ts.isBlock(callback.body) &&
              callback.body.statements.every((statement) => ts.isEmptyStatement(statement));
            const ui = isZaytraTest && options ? optionValue(options, "ui") : undefined;
            tests.push({
              ...(layer === "unit" &&
              (name.endsWith(".each") || (first && ts.isTemplateExpression(first)))
                ? { parameterized: true }
                : {}),
              ...(ui ? { ui: extractStringLiterals(ui, context.bindings) } : {}),
              title,
              empty: Boolean(empty),
              scenarios,
              surfaces: combinedSurfaces,
              aspects,
              tags: combinedTags,
            });
          }
        }

        if (callback) {
          const parameter = callback.parameters[0]?.name;
          const childTestContext =
            isTest && parameter && ts.isIdentifier(parameter)
              ? parameter.text
              : context.testContext;
          visit(callback.body, {
            testContext: childTestContext,
            inTest: isTest || context.inTest,
            bindings: context.bindings,
            inheritedScenarios: isGroup ? inheritedScenarios : [],
            inheritedAspects: isGroup ? aspects : [],
            inheritedSurfaces: combinedSurfaces,
            inheritedTags: combinedTags,
          });
        }
        return;
      }
    }

    ts.forEachChild(node, (child) => visit(child, context));
  }

  visit(sf, {
    bindings: new Map(),
    inheritedScenarios: [],
    inheritedAspects: [],
    inheritedSurfaces: [],
    inheritedTags: [],
  });

  return {
    path: relativePath.replaceAll("\\", "/"),
    layer,
    layout,
    declaredSurfaces: [...declaredSurfaces].toSorted(),
    tests,
    skippedCount,
  };
}

/** Scans all E2E and unit/integration test files of a Zaytra project. */
export function scanProjectTests(rootDir: string, knownUnits?: KnownUnits): ScannedTestFile[] {
  const options = { cwd: rootDir, absolute: true, nodir: true, ignore: E2E_IGNORE };
  const e2ePaths = globSync(`${E2E_DIR}/${E2E_TEST_MATCH}`, { ...options, dot: true }).toSorted();
  const unitPaths = globSync(UNIT_TEST_MATCH, options).toSorted();

  const files: ScannedTestFile[] = [];
  for (const absolutePath of e2ePaths) {
    const rel = relative(rootDir, absolutePath).replaceAll("\\", "/");
    files.push(scanTestFile(absolutePath, rel, "e2e", knownUnits));
  }
  for (const absolutePath of unitPaths) {
    const rel = relative(rootDir, absolutePath).replaceAll("\\", "/");
    files.push(scanTestFile(absolutePath, rel, "unit", knownUnits));
  }
  return files;
}
