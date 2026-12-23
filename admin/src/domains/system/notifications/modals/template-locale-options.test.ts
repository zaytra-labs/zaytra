import { describe, expect, it } from "vitest";
import { LocaleCode } from "@/graphql/types";
import { templateLocaleOptions } from "./template-locale-options";

describe("Notification language options", () => {
  it("retains every API code and makes languages and regional variants searchable", () => {
    const options = templateLocaleOptions("en");
    expect(options.map(({ value }) => value).toSorted()).toEqual(
      Object.values(LocaleCode).toSorted(),
    );
    expect(options).toContainEqual({ value: LocaleCode.En, label: "English (en)" });
    expect(options.find(({ value }) => value === LocaleCode.PtBr)?.label).toMatch(
      /Portuguese.*\(pt_BR\)/,
    );
    expect(
      templateLocaleOptions("de").find(({ value }) => value === LocaleCode.En)?.label,
    ).not.toBe("English (en)");
  });
});
