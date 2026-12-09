import { createMessageId } from "../config/localization/message-ids.mjs";
import { readFileSync } from "node:fs";
import { scopeForFile, scopePath } from "../config/localization/scopes.mjs";
import { resolveLocalePackages } from "../config/localization/packages.mjs";
import { relative, sep, join } from "node:path";
import { spawnSync } from "node:child_process";
import { parse } from "@babel/parser";
import traverseModule from "@babel/traverse";
const traverse = traverseModule.default,
  root = new URL("../../", import.meta.url).pathname.replace(/\/$/, ""),
  src = join(root, "admin/src"),
  catalogs = resolveLocalePackages().get("en").catalogs,
  names =
    /^(?:label|title|description|help|hint|tooltip|message|placeholder|headerName|emptyText|shortLabel|sourceTypeLabel|.*(?:Label|Title|Text|Description|Placeholder))$/;
const apply = (p, a, b) => {
  const f = relative(root, p).split(sep).join("/"),
    m = (v, x) =>
      v
        .replace(/\n$/, "")
        .split("\n")
        .map((l) => x + l)
        .join("\n"),
    r = spawnSync("apply_patch", {
      input: `*** Begin Patch\n*** Update File: ${f}\n@@\n${m(a, "-")}\n${m(b, "+")}\n*** End Patch\n`,
      encoding: "utf8",
    });
  if (r.status !== 0) {
    throw Error(r.stderr);
  }
};
for (const arg of process.argv.slice(2)) {
  const p = join(root, arg),
    source = readFileSync(p, "utf8"),
    ast = parse(source, {
      sourceType: "module",
      plugins: ["typescript", "jsx", "decorators-legacy", "importAttributes"],
    }),
    rs = [];
  let imp,
    has = false;
  traverse(ast, {
    ImportDeclaration(q) {
      if (q.node.source.value === "react-intl") {
        imp = q.node;
        has = q.node.specifiers.some(
          (s) => s.type === "ImportSpecifier" && s.imported.name === "FormattedMessage",
        );
      }
    },
    ObjectProperty(q) {
      if (q.getFunctionParent()) {
        return;
      }
      const n = q.node.key.type === "Identifier" ? q.node.key.name : q.node.key.value,
        v = q.node.value;
      if (
        !names.test(n) ||
        v.type !== "StringLiteral" ||
        v.value.startsWith("admin.") ||
        !/[A-Za-z]{2}/.test(v.value)
      ) {
        return;
      }
      const scope = scopeForFile(relative(src, p).split(sep).join("/"), source);
      const catalog = catalogs.get(scope)?.messages;
      if (!catalog) {
        throw new Error(`Declare English scope ${scope} first`);
      }
      const id = createMessageId(relative(src, p).split(sep).join("/"), v.value, scope);
      if (Object.hasOwn(catalog, id) && catalog[id] !== v.value) {
        throw new Error(
          `Message ID collision: ${id}. Provide an explicit ID with a semantic qualifier.`,
        );
      }
      catalog[id] = v.value;
      rs.push({ start: v.start, end: v.end, value: `<FormattedMessage id="${id}" />` });
    },
  });
  if (!rs.length) {
    continue;
  }
  if (!has) {
    if (imp) {
      const b = source.indexOf("{", imp.start);
      rs.push({ start: b + 1, end: b + 1, value: " FormattedMessage," });
    } else {
      const last = ast.program.body.filter((n) => n.type === "ImportDeclaration").at(-1),
        pos = last?.end ?? 0;
      rs.push({
        start: pos,
        end: pos,
        value: `${pos ? "\n" : ""}import { FormattedMessage } from "react-intl";`,
      });
    }
  }
  rs.sort((a, b) => b.start - a.start);
  apply(
    p,
    source,
    rs.reduce((v, r) => v.slice(0, r.start) + r.value + v.slice(r.end), source),
  );
}
for (const [scope, { messages: catalog }] of catalogs) {
  const cp = join(root, `packages/admin-locales/en/messages/${scopePath(scope)}.json`);
  const before = readFileSync(cp, "utf8"),
    after = JSON.stringify(Object.fromEntries(Object.entries(catalog).sort()), null, 2) + "\n";
  if (before !== after) {
    apply(cp, before, after);
  }
}
