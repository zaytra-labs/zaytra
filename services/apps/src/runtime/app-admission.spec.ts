import { describe, expect, it } from "@jest/globals";
import { admitApp } from "./app-admission.js";
import { assertAppApplicationConfig } from "./app-discovery.js";

const manifest = { code: "crm", version: "1.2.0", permissions: ["media.fileGet"] };
const approval = {
  owner: "sales-platform",
  supplier: "Example CRM",
  version: "1.2.0",
  permissions: ["media.fileGet"],
  destinations: ["api.crm.example.com"],
  data: "contact name and address",
};

describe("admitApp", () => {
  it("SC-apa1: a live deployment starts only the reviewed version and permissions", () => {
    expect(admitApp(manifest, approval, true)).toEqual(approval);
    expect(() => admitApp(manifest, undefined, true)).toThrow('App "crm" is not approved');
    expect(() => admitApp({ ...manifest, version: "1.3.0" }, approval, true)).toThrow(
      "covers version 1.2.0",
    );
    expect(() =>
      admitApp({ ...manifest, permissions: ["media.fileGet", "iam.users"] }, approval, true),
    ).toThrow("does not cover permissions: iam.users");
    expect(() => admitApp(manifest, { ...approval, owner: "" }, true)).toThrow("owner");
  });

  it("SC-apa1: a live deployment refuses an approval that nobody filled in", () => {
    const template = { ...approval, owner: "REPLACE_WITH_OWNING_TEAM" };
    expect(() => admitApp(manifest, template, true)).toThrow("placeholder in owner");
    expect(() => admitApp(manifest, { ...approval, data: "${APP_DATA}" }, true)).toThrow("data");
    expect(admitApp(manifest, template, false)).toEqual(template);
  });

  it("SC-apa1: a sandbox runs without an approval and still checks a present one", () => {
    expect(admitApp(manifest, undefined, false)).toBeUndefined();
    expect(() => admitApp(manifest, { ...approval, version: "9.0.0" }, false)).toThrow("9.0.0");
  });
});

describe("a withdrawn App", () => {
  it("SC-apa2: must be disabled first", () => {
    expect(() => assertAppApplicationConfig("crm", { withdrawn: true })).toThrow("enabled: false");
    expect(() =>
      assertAppApplicationConfig("crm", { enabled: false, withdrawn: true }),
    ).not.toThrow();
  });
});
