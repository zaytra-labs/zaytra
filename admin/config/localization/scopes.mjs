export const domainScopes = {
  auth: "auth",
  onboarding: "auth",
  workspace: "workspace",
  profile: "profile",
  system: "system",
  audit: "system",
  media: "media",
  apps: "apps",
  ops: "ops",
};

export const prefixMap = Object.fromEntries(
  [...new Set(["core", "navigation", ...Object.values(domainScopes)])].map((scope) => [
    `admin.${scope.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())}.`,
    scope,
  ]),
);

export function scopePath(scope) {
  return scope.startsWith("app:") ? `apps/${scope.slice(4)}` : scope;
}

export function scopeForFile(file, source = "") {
  const explicit = source.match(/\bintlScope\s*[:=]\s*["']([^"']+)["']/)?.[1];
  if (explicit) {
    return explicit;
  }
  if (/\/(register|domain)\.tsx?$/.test(`/${file}`)) {
    return "navigation";
  }
  if (
    /^(layouts|ui-kit|sdk|shared|graphql)\//.test(file) ||
    file === "localization/scope-boundary.tsx"
  ) {
    return "core";
  }
  const app = file.match(/^domains\/apps\/(zaytra-[^/]+)\//)?.[1];
  if (app) {
    return `app:${app}`;
  }
  const domain = file.match(/^domains\/([^/]+)\//)?.[1];
  if (domainScopes[domain]) {
    return domainScopes[domain];
  }
  throw new Error(`Ambiguous localization scope in ${file}; add // intlScope: "scope"`);
}

export function scopeForId(id) {
  for (const [prefix, scope] of Object.entries(prefixMap)) {
    if (id.startsWith(prefix)) {
      return scope;
    }
  }
  const app = id.match(/^admin\.app\.([a-z][a-z0-9-]*)\./)?.[1];
  if (app) {
    return `app:${app}`;
  }
  throw new Error(`Message ${id} needs an explicit scope namespace`);
}
