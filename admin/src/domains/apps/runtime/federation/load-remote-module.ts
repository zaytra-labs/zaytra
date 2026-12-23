import type { ComponentType } from "react";
import { isLocalRemote } from "../descriptors";
import type { AdminExtensionDescriptor } from "zaytra/admin";
import { withExtensionLocalization } from "../extension-localization";
import { ExtensionRemoteLoadError } from "./errors";
import { getFederationRuntime } from "./runtime";
import { registerExtensionRemote } from "./register-remote";

type RemoteModule = { default: ComponentType<never> };
type LocalModuleLoader = () => Promise<RemoteModule>;

const localModules = new Map<string, LocalModuleLoader>();
const loadedModules = new Map<string, Promise<RemoteModule>>();
const REMOTE_LOAD_TIMEOUT_MS = 15_000;
const REMOTE_LOAD_ATTEMPTS = 2;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = window.setTimeout(
      () => reject(new Error(`Remote load timed out after ${timeoutMs}ms`)),
      timeoutMs,
    );
    promise.then(
      (value) => {
        window.clearTimeout(timeout);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timeout);
        reject(error);
      },
    );
  });
}

/** Module of an extension built into the shell (`local:<code>`), by its remote name. */
export function registerLocalExtensionModule<TProps>(
  remoteName: string,
  module: string,
  loader: () => Promise<{ default: ComponentType<TProps> }>,
): void {
  localModules.set(`${remoteName}:${module}`, loader as unknown as LocalModuleLoader);
}

async function loadRemote(descriptor: AdminExtensionDescriptor, module: string) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= REMOTE_LOAD_ATTEMPTS; attempt += 1) {
    try {
      // A retry recreates the remote: the MF runtime caches a failed initialization.
      await registerExtensionRemote(descriptor, { force: attempt > 1 });
      const runtime = await getFederationRuntime();
      const exposed = module.replace(/^\.\//, "");
      const loaded = await withTimeout(
        runtime.loadRemote<RemoteModule>(`${descriptor.remote.name}/${exposed}`),
        REMOTE_LOAD_TIMEOUT_MS,
      );
      if (!loaded?.default) {
        throw new Error("Remote module has no default component export");
      }
      console.info("[AdminExtensions] Remote module loaded", {
        extension: descriptor.key,
        version: descriptor.version,
        module,
        attempt,
      });
      return loaded;
    } catch (error) {
      lastError = error;
      console.warn("[AdminExtensions] Remote module load attempt failed", {
        extension: descriptor.key,
        version: descriptor.version,
        module,
        attempt,
        error,
      });
    }
  }
  throw lastError;
}

export function loadExtensionModule(
  descriptor: AdminExtensionDescriptor,
  module: string,
): Promise<RemoteModule> {
  // `contentHash` in the key: a new module build is loaded again without reloading the shell.
  const { name, manifestUrl, contentHash } = descriptor.remote;
  const cacheKey = `${descriptor.scope}:${name}:${manifestUrl}:${contentHash}:${module}`;
  const current = loadedModules.get(cacheKey);
  if (current) {
    return current;
  }

  const promise = (async () => {
    try {
      let loaded: RemoteModule;
      if (isLocalRemote(descriptor.remote)) {
        const localLoader = localModules.get(`${descriptor.remote.name}:${module}`);
        if (!localLoader) {
          throw new Error(`Local module "${module}" of ${descriptor.key} is not registered`);
        }
        loaded = await localLoader();
      } else {
        loaded = await loadRemote(descriptor, module);
      }
      return { default: withExtensionLocalization(descriptor, loaded.default) };
    } catch (error) {
      throw new ExtensionRemoteLoadError(descriptor.key, module, error);
    }
  })().catch((error: unknown) => {
    loadedModules.delete(cacheKey);
    throw error;
  });

  loadedModules.set(cacheKey, promise);
  return promise;
}
