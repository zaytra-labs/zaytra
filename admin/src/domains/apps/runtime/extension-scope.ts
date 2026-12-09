export class ExtensionScopeDisposedError extends Error {
  constructor(owner: string) {
    super(`Admin extension scope "${owner}" has been disposed`);
    this.name = "ExtensionScopeDisposedError";
  }
}

/** Lifetime of an active extension: after `dispose`, its SDK calls are rejected. */
export class ExtensionScope {
  private active = true;

  constructor(readonly owner: string) {}

  assertActive(): void {
    if (!this.active) {
      throw new ExtensionScopeDisposedError(this.owner);
    }
  }

  dispose(): void {
    this.active = false;
  }

  get isActive(): boolean {
    return this.active;
  }
}
