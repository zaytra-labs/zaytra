import { catalogLoaders } from "./generated/catalog-loaders";

export class CatalogLoadError extends Error {}

type Messages = Record<string, string>;
const catalogs = new Map<string, Promise<Messages>>();
const compositions = new Map<string, Promise<Messages>>();
const failures = new Set<string>();
const emptyMessages: Messages = {};

/** Extension module catalogs: loaded from their remote rather than from the shell build. */
const extensionCatalogs = new Map<string, (locale: string) => Promise<Messages>>();

export function hasScope(scope: string): boolean {
  return Object.hasOwn(catalogLoaders.en, scope) || extensionCatalogs.has(scope);
}

/** Registers an extension module's catalogs as a localization scope. */
export function registerExtensionCatalog(
  scope: string,
  load: (locale: string) => Promise<Messages>,
): void {
  extensionCatalogs.set(scope, load);
}

function loadCatalog(locale: string, scope: string): Promise<Messages> {
  if (!hasScope(scope)) {
    throw new Error(`Unknown Admin localization scope: ${scope}`);
  }
  const key = JSON.stringify([locale, scope]);
  const cached = catalogs.get(key);
  if (cached) {
    return cached;
  }
  const extensionLoader = extensionCatalogs.get(scope);
  const loader = extensionLoader
    ? () => extensionLoader(locale).then((messages) => ({ default: messages }))
    : catalogLoaders[locale]?.[scope];
  const promise = loader
    ? loader()
        .then((module) => module.default)
        .catch((cause: unknown) => {
          throw new CatalogLoadError(`Unable to load ${locale}/${scope}`, { cause });
        })
    : Promise.resolve(emptyMessages);
  catalogs.set(key, promise);
  void promise.catch(() => failures.add(key));
  return promise;
}

export function loadMessages(locale: string, scopes: readonly string[]): Promise<Messages> {
  const ordered = [...new Set(["core", "navigation", ...scopes])].sort();
  const key = JSON.stringify([locale, ordered]);
  const cached = compositions.get(key);
  if (cached) {
    return cached;
  }
  const promise = Promise.all([
    Promise.all(ordered.map((scope) => loadCatalog("en", scope))),
    locale === "en"
      ? Promise.resolve([])
      : Promise.all(ordered.map((scope) => loadCatalog(locale, scope))),
  ]).then(([english, selected]) => Object.assign({}, ...english, ...selected) as Messages);
  compositions.set(key, promise);
  void promise.catch(() => failures.add(key));
  return promise;
}

export function retryFailedCatalogs(): void {
  for (const key of failures) {
    catalogs.delete(key);
    compositions.delete(key);
  }
  failures.clear();
}
