import type { ApiNotificationEffectiveTemplate, LocaleCode } from "@/graphql/types";

export interface TemplateDraft {
  subject: string;
  body: string;
  plainText: string;
}

export function toDraft(
  template: Pick<
    ApiNotificationEffectiveTemplate,
    "locale" | "subjectTemplate" | "bodyTemplate" | "plainTextTemplate"
  >,
  locale: LocaleCode,
): TemplateDraft {
  return {
    subject: template.subjectTemplate ?? "",
    body: template.bodyTemplate,
    // A new translation derives its plain text from the translated HTML.
    plainText: template.locale === locale ? (template.plainTextTemplate ?? "") : "",
  };
}
