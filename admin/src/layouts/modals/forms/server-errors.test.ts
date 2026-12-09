import { describe, expect, it } from "vitest";
import { mapServerErrors } from "./server-errors";

const knownFields = ["name", "handle", "phoneNumbers"];

describe("mapServerErrors", () => {
  it("binds an error to a field by the last path segment", () => {
    const result = mapServerErrors([{ field: ["input", "name"], message: "bad" }], {
      knownFields,
    });

    expect(result.fieldErrors).toEqual([{ field: "name", message: "bad" }]);
    expect(result.formErrors).toEqual([]);
  });

  it("applies fieldMap by full path and by segment", () => {
    const result = mapServerErrors(
      [
        { field: ["details", "title"], message: "a" },
        { field: ["input", "content"], message: "b" },
      ],
      {
        knownFields: ["name", "description"],
        fieldMap: { "details.title": "name", content: "description" },
      },
    );

    expect(result.fieldErrors).toEqual([
      { field: "name", message: "a" },
      { field: "description", message: "b" },
    ]);
  });

  it("errors without a field or with an unknown field go to the banner", () => {
    const result = mapServerErrors(
      [
        { field: null, message: "global" },
        { field: ["unknown"], message: "orphan" },
      ],
      { knownFields },
    );

    expect(result.fieldErrors).toEqual([]);
    expect(result.formErrors).toEqual(["global", "orphan"]);
  });

  it("keeps the first error of a field", () => {
    const result = mapServerErrors(
      [
        { field: ["name"], message: "first" },
        { field: ["name"], message: "second" },
      ],
      { knownFields },
    );

    expect(result.fieldErrors).toEqual([{ field: "name", message: "first" }]);
  });

  it("a nested array path collapses to the form field", () => {
    const result = mapServerErrors([{ field: ["phoneNumbers", "0", "value"], message: "dup" }], {
      knownFields,
    });

    expect(result.fieldErrors).toEqual([{ field: "phoneNumbers", message: "dup" }]);
  });
});
