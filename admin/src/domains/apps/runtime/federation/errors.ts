export class ExtensionRemoteLoadError extends Error {
  constructor(
    readonly extensionKey: string,
    readonly module: string,
    cause?: unknown,
  ) {
    super(`Unable to load admin extension module "${extensionKey}:${module}"`, { cause });
    this.name = "ExtensionRemoteLoadError";
  }
}
