import { describe, expect, it } from "vitest";
import { LocaleCode } from "@/graphql/types";
import { toDraft } from "./template-draft";

describe("Notification translation drafts", () => {
  const template = {
    locale: LocaleCode.En,
    subjectTemplate: "Code",
    bodyTemplate: "<p>Use this code</p>",
    plainTextTemplate: "Your code",
  };

  it("SC-nd8p seeds a translation without the fallback plain text", () => {
    expect(toDraft(template, LocaleCode.PtBr)).toEqual({
      subject: template.subjectTemplate,
      body: template.bodyTemplate,
      plainText: "",
    });
  });

  it("SC-nd8p keeps explicit plain text when editing the same language", () => {
    expect(toDraft({ ...template, locale: LocaleCode.PtBr }, LocaleCode.PtBr).plainText).toBe(
      template.plainTextTemplate,
    );
  });
});
