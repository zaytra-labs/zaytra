import { authorize } from "../../services/authorize.js";
import { BaseScript, ZodSchema } from "../../kernel/BaseScript.js";
import {
  batchAuthorizeInputSchema,
  type BatchAuthorizeParams,
  type BatchAuthorizeResult,
} from "./dto/BatchAuthorizeDto.js";

export class BatchAuthorizeScript extends BaseScript<BatchAuthorizeParams, BatchAuthorizeResult> {
  static readonly readOnly = true;

  @ZodSchema(batchAuthorizeInputSchema)
  protected async execute(params: BatchAuthorizeParams): Promise<BatchAuthorizeResult> {
    return { results: await authorize(this.repository.authorization, params, params.requests) };
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
