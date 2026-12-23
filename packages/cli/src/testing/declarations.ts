import ts from "typescript";
import { fail, literal, properties, unwrap } from "../service-generation/ast.js";

function parse(path: string, source: string) {
  const sf = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const problems = (sf as ts.SourceFile & { parseDiagnostics: ts.Diagnostic[] }).parseDiagnostics;
  if (problems.length) {
    fail(sf, ts.flattenDiagnosticMessageText(problems[0]!.messageText, "\n"));
  }
  return sf;
}

function array(node: ts.Expression) {
  const value = unwrap(node);
  if (!ts.isArrayLiteralExpression(value)) {
    return fail(value, "Expected a static inventory array");
  }
  return value.elements;
}

function workflow(node: ts.Expression, variable?: string, value?: string) {
  const fields = properties(
    node,
    new Set([
      "name",
      "className",
      "execution",
      "authorization",
      "serviceAccess",
      "queue",
      "commandRecovery",
    ]),
  );
  function field(key: string): string | undefined {
    const expression = fields.get(key);
    if (!expression) {
      return undefined;
    }
    const property = unwrap(expression);
    if (ts.isStringLiteralLike(property)) {
      return property.text;
    }
    if (variable && ts.isTemplateExpression(property)) {
      return (
        property.head.text +
        property.templateSpans
          .map((span) => {
            if (!ts.isIdentifier(span.expression) || span.expression.text !== variable) {
              fail(span, "Unresolved workflow template");
            }
            return value + span.literal.text;
          })
          .join("")
      );
    }
    return fail(property, "Unresolved workflow field " + key);
  }
  return {
    name: field("name") || fail(node, "Missing workflow name"),
    className: field("className"),
    execution: field("execution"),
    authorization: field("authorization"),
    queue: field("queue"),
    commandRecovery: field("commandRecovery"),
    serviceAccess: fields.has("serviceAccess") ? true : undefined,
  };
}

// Read the same declarations from disk and Git without evaluating project modules.
export function nestWorkflows(path: string, source: string) {
  const sf = parse(path, source);
  for (const statement of sf.statements) {
    if (!ts.isVariableStatement(statement)) {
      continue;
    }
    for (const decl of statement.declarationList.declarations) {
      if (decl.name.getText() !== "runtimeDeclaration" || !decl.initializer) {
        continue;
      }
      const fields = properties(decl.initializer, new Set(["workflows"]));
      const list = fields.get("workflows") ?? fail(decl, "Missing workflow list");
      return array(list).flatMap((element) => {
        if (!ts.isSpreadElement(element)) {
          return [workflow(element)];
        }
        const call = element.expression;
        if (
          !ts.isCallExpression(call) ||
          !ts.isPropertyAccessExpression(call.expression) ||
          call.expression.name.text !== "map"
        ) {
          return fail(call, "Unsupported workflow spread");
        }
        const mapper = call.arguments[0];
        if (
          !mapper ||
          !ts.isArrowFunction(mapper) ||
          ts.isBlock(mapper.body) ||
          mapper.parameters.length !== 1
        ) {
          return fail(call, "Expected literal workflow templates");
        }
        const body = mapper.body;
        return array(call.expression.expression).map((item) => {
          const value = literal(item);
          if (typeof value !== "string") {
            fail(item, "Expected a string template parameter");
          }
          return workflow(body, mapper.parameters[0]!.name.getText(), value);
        });
      });
    }
  }
  return fail(sf, "Missing runtimeDeclaration");
}

export function appOperations(path: string, source: string) {
  const sf = parse(path, source);
  for (const statement of sf.statements) {
    if (!ts.isVariableStatement(statement)) {
      continue;
    }
    for (const decl of statement.declarationList.declarations) {
      if (!decl.initializer) {
        continue;
      }
      const call = unwrap(decl.initializer);
      if (
        !ts.isCallExpression(call) ||
        call.expression.getText() !== "defineAppManifest" ||
        !call.arguments[0]
      ) {
        continue;
      }
      const fields = properties(call.arguments[0], new Set(["workflows", "capabilities"]));
      const workflows = fields.get("workflows");
      const capabilities = fields.get("capabilities");
      return {
        workflows: workflows ? [...properties(workflows).keys()] : [],
        capabilities: capabilities
          ? array(capabilities).map((item) => {
              const cap = properties(item, new Set(["key", "operations"]));
              const key = literal(cap.get("key") ?? fail(item, "Missing capability key"));
              if (typeof key !== "string" || !key) {
                fail(item, "Expected a capability key");
              }
              const operations = cap.get("operations");
              return {
                key: key as string,
                operations: operations ? [...properties(operations).keys()] : [],
              };
            })
          : [],
      };
    }
  }
  return fail(sf, "Expected defineAppManifest({...})");
}
