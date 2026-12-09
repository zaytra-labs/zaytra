import { describe, expect, it } from "vitest";
import { editQuotedRawSearch } from "./raw-search-input";

describe("quoted raw search editing", () => {
  it.each([
    ["delete opening quote", 'query"', 0, "query", 0],
    ["delete closing quote", '"query', 6, "query", 6],
    ["delete both quotes", "query", 5, "query", 5],
    ["replace the whole input", "other", 5, "other", 5],
    ["clear the whole input", "", 0, "", 0],
    ["clear the content", '""', 1, "", 1],
    ["edit inside quotes", '"qXery"', 3, "qXery", 3],
    ["append outside closing quote", '"query"x', 8, 'query"x', 8],
    ["prepend outside opening quote", 'x"query"', 1, 'x"query', 1],
    ["preserve literal quotes inside query", '"qu"ery"', 4, 'qu"ery', 4],
    ["keep unchanged input", '"query"', 4, "query", 4],
  ] as const)("%s", (_name, editedInput, cursor, expectedValue, expectedCursor) => {
    expect(editQuotedRawSearch("query", editedInput, cursor, cursor)).toEqual({
      value: expectedValue,
      selectionStart: expectedCursor,
      selectionEnd: expectedCursor,
    });
  });
});
