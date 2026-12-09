const structuralParts = new Set([
  "components",
  "modals",
  "hooks",
  "utils",
  "layouts",
  "shared",
  "ui-kit",
  "src",
  "sections",
  "components-ui",
  "index",
  "register",
  "domain",
]);

export function camelCase(value) {
  const [first = "", ...rest] = value.split(/[^a-zA-Z0-9]+/).filter(Boolean);
  return first + rest.map((part) => part[0].toUpperCase() + part.slice(1)).join("");
}

export function scopeNamespace(scope) {
  return scope.startsWith("app:") ? `app.${scope.slice(4)}` : camelCase(scope);
}

export function createMessageId(file, message, scope) {
  let parts = file.replace(/\.tsx?$/, "").split("/");
  const namespace = scopeNamespace(scope);
  if (parts[0] === "domains") {
    parts = parts.slice(1);
    if (parts[0] === "apps" && scope.startsWith("app:")) {
      parts = parts.slice(2);
    } else if (
      (scope !== "navigation" && camelCase(parts[0]) === namespace) ||
      ["audit", "dashboard", "onboarding"].includes(parts[0])
    ) {
      parts = parts.slice(1);
    }
  }
  const context = [];
  for (const part of parts) {
    if (structuralParts.has(part)) {
      continue;
    }
    const name = camelCase(part);
    if (context.at(-1) !== name) {
      context.push(name);
    }
  }
  const words = message
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (!words.length) {
    throw new Error(`Provide an explicit semantic message ID in ${file}`);
  }
  const name = camelCase(words.slice(0, 8).join(" "));
  return ["admin", namespace, ...context, name].join(".");
}
