"use client";
import type { ApiGenericUserError } from "@/graphql/types";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";

export function configurationErrorMessages(errors: ApiGenericUserError[], error?: Error | null) {
  return [
    ...new Set([
      ...errors.map((item) => [item.field?.join(" → "), item.message].filter(Boolean).join(": ")),
      ...(error ? [error.message] : []),
    ]),
  ];
}
export function ConfigurationErrors({ errors }: { errors: string[] }) {
  return <FormErrorBanner global={errors} testId="configuration-errors" />;
}
