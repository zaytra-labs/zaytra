import { BaseScript } from "../../../kernel/BaseScript.js";

export class FileDeleteReadScript extends BaseScript<
  { readonly fileId: string },
  { readonly exists: boolean }
> {
  protected async execute(params: { readonly fileId: string }) {
    return { exists: (await this.findProjectFile(params.fileId, true)) !== null };
  }

  protected handleError(error: unknown): { readonly exists: boolean } {
    throw error;
  }
}
