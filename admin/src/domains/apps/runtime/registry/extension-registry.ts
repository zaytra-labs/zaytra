import type { AdminExtensionDescriptor, AdminSdk } from "zaytra/admin";
import type { ExtensionScope } from "../extension-scope";

export interface ActiveExtension {
  descriptor: AdminExtensionDescriptor;
  scope: ExtensionScope;
  sdk: AdminSdk;
}

class ExtensionRegistry {
  private extensions = new Map<string, ActiveExtension>();
  private listeners = new Set<() => void>();
  private revision = 0;

  replace(extensions: readonly ActiveExtension[]): void {
    this.extensions = new Map(extensions.map((extension) => [extension.descriptor.key, extension]));
    this.revision += 1;
    this.emit();
  }

  /**
   * Reset to the "descriptors not loaded yet" state (`revision` 0): the extension page
   * shows loading rather than "extension is not active" until the new project's descriptors arrive.
   */
  reset(): void {
    this.extensions = new Map();
    this.revision = 0;
    this.emit();
  }

  get(key: string): ActiveExtension | undefined {
    return this.extensions.get(key);
  }

  getAll(): ActiveExtension[] {
    return [...this.extensions.values()];
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSnapshot = (): number => this.revision;

  private emit(): void {
    this.listeners.forEach((listener) => listener());
  }
}

export const extensionRegistry = new ExtensionRegistry();
