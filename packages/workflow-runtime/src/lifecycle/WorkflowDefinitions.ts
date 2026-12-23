import "reflect-metadata";
import {
  WORKFLOW_STEP_METADATA_KEY,
  SIDE_EFFECT_STEP_METADATA_KEY,
} from "../workflow/decorators.js";
import { TRANSACTIONAL_STEP_METADATA_KEY } from "../transaction/decorators.js";

/** Bootstrap-only discovery from existing static decorator metadata, never workflow inputs. */
export function workflowStepNames(instance: unknown): string[] {
  const names = new Set<string>();
  const seen = new Set<string>();
  for (
    let target = instance && Object.getPrototypeOf(instance);
    target && target !== Object.prototype;
    target = Object.getPrototypeOf(target)
  ) {
    for (const method of Object.getOwnPropertyNames(target)) {
      if (seen.has(method)) {
        continue;
      }
      seen.add(method);
      for (const key of [
        WORKFLOW_STEP_METADATA_KEY,
        SIDE_EFFECT_STEP_METADATA_KEY,
        TRANSACTIONAL_STEP_METADATA_KEY,
      ]) {
        const metadata = Reflect.getOwnMetadata(key, target, method) as
          { name?: string } | undefined;
        if (metadata) {
          names.add(metadata.name ?? method);
        }
      }
    }
  }
  return [...names];
}
