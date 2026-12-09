import { describe, it, expect, beforeEach, vi } from "vitest";
import { GraphQLResolveInfo } from "graphql";

// Mock graphql-parse-resolve-info
vi.mock("graphql-parse-resolve-info", () => ({
  parseResolveInfo: vi.fn(),
}));

// Import after mock
import { parseResolveInfo } from "graphql-parse-resolve-info";
import { parseGraphqlInfo } from "./graphqlArgsParser.js";
import { getGraphqlQueryBranches } from "../graphqlResult.js";

const mockParseResolveInfo = parseResolveInfo as ReturnType<typeof vi.fn>;

// Helper to create a ResolveTree field
const mockField = (
  name: string,
  opts: {
    args?: Record<string, unknown>;
    fieldsByTypeName?: Record<string, Record<string, unknown>>;
  } = {},
) => ({
  name,
  alias: name,
  args: opts.args ?? {},
  fieldsByTypeName: opts.fieldsByTypeName ?? {},
});

// Helper to create an aliased field
const mockAliasedField = (
  alias: string,
  name: string,
  opts: {
    args?: Record<string, unknown>;
    fieldsByTypeName?: Record<string, Record<string, unknown>>;
  } = {},
) => ({
  name,
  alias,
  args: opts.args ?? {},
  fieldsByTypeName: opts.fieldsByTypeName ?? {},
});

describe("parseGraphqlInfo", () => {
  const mockInfo = {} as GraphQLResolveInfo;

  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe("basic parsing", () => {
    it("returns empty object when parseResolveInfo returns null", () => {
      mockParseResolveInfo.mockReturnValue(null);

      const result = parseGraphqlInfo(mockInfo);

      expect(result).toEqual({});
    });

    it("parses scalar fields into fields array", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          Task: {
            id: mockField("id"),
            title: mockField("title"),
            handle: mockField("handle"),
          },
        },
      });

      const result = parseGraphqlInfo(mockInfo);

      expect(result).toEqual({
        fields: ["id", "title", "handle"],
      });
    });

    it("skips introspection fields", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          Task: {
            __typename: mockField("__typename"),
            id: mockField("id"),
            name: mockField("name"),
          },
        },
      });

      const result = parseGraphqlInfo(mockInfo);

      expect(result).toEqual({
        fields: ["id", "name"],
      });
      expect(result.fields).not.toContain("__typename");
    });
  });

  describe("fields with args", () => {
    it("puts fields with args into populate", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          Task: {
            id: mockField("id"),
            subtasks: mockField("subtasks", {
              args: { first: 10, after: "cursor123" },
            }),
          },
        },
      });

      const result = parseGraphqlInfo(mockInfo);

      expect(result).toEqual({
        fields: ["id"],
        populate: {
          subtasks: {
            args: { first: 10, after: "cursor123" },
          },
        },
      });
    });
  });

  describe("nested fields (relations)", () => {
    it("puts fields with children into populate with nested structure", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          Task: {
            id: mockField("id"),
            subtasks: mockField("subtasks", {
              fieldsByTypeName: {
                TaskSubtask: {
                  id: mockField("id"),
                  code: mockField("code"),
                },
              },
            }),
          },
        },
      });

      const result = parseGraphqlInfo(mockInfo);

      expect(result).toEqual({
        fields: ["id"],
        populate: {
          subtasks: {
            fields: ["id", "code"],
          },
        },
      });
    });

    it("handles deeply nested fields (3+ levels)", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          Task: {
            id: mockField("id"),
            subtasks: mockField("subtasks", {
              args: { first: 10 },
              fieldsByTypeName: {
                TaskSubtask: {
                  id: mockField("id"),
                  code: mockField("code"),
                  capacity: mockField("capacity", {
                    args: { teamId: "team-1" },
                    fieldsByTypeName: {
                      Capacity: {
                        points: mockField("points"),
                        team: mockField("team", {
                          fieldsByTypeName: {
                            Team: {
                              id: mockField("id"),
                              name: mockField("name"),
                            },
                          },
                        }),
                      },
                    },
                  }),
                },
              },
            }),
          },
        },
      });

      const result = parseGraphqlInfo(mockInfo);

      expect(result).toEqual({
        fields: ["id"],
        populate: {
          subtasks: {
            args: { first: 10 },
            fields: ["id", "code"],
            populate: {
              capacity: {
                args: { teamId: "team-1" },
                fields: ["points"],
                populate: {
                  team: {
                    fields: ["id", "name"],
                  },
                },
              },
            },
          },
        },
      });
    });
  });

  describe("alias support", () => {
    it("includes fieldName when field is aliased", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          Task: {
            firstFive: mockAliasedField("firstFive", "subtasks", {
              args: { first: 5 },
            }),
            allSubtasks: mockAliasedField("allSubtasks", "subtasks", {
              args: { first: 100 },
            }),
          },
        },
      });

      const result = parseGraphqlInfo(mockInfo);

      expect(result).toEqual({
        populate: {
          firstFive: {
            fieldName: "subtasks",
            args: { first: 5 },
          },
          allSubtasks: {
            fieldName: "subtasks",
            args: { first: 100 },
          },
        },
      });
    });

    it("does not include fieldName when field is not aliased", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          Task: {
            subtasks: mockField("subtasks", { args: { first: 10 } }),
          },
        },
      });

      const result = parseGraphqlInfo(mockInfo);

      // fieldName should be undefined when not aliased
      expect(result.populate?.subtasks?.fieldName).toBeUndefined();
    });

    it("handles aliases with nested children", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          Task: {
            topSubtasks: mockAliasedField("topSubtasks", "subtasks", {
              args: { first: 3 },
              fieldsByTypeName: {
                TaskSubtask: {
                  id: mockField("id"),
                  code: mockField("code"),
                },
              },
            }),
          },
        },
      });

      const result = parseGraphqlInfo(mockInfo);

      expect(result).toEqual({
        populate: {
          topSubtasks: {
            fieldName: "subtasks",
            args: { first: 3 },
            fields: ["id", "code"],
          },
        },
      });
    });

    it("handles multiple aliases for same field with different args", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          Task: {
            published: mockAliasedField("published", "subtasks", {
              args: { where: { isPublished: true } },
              fieldsByTypeName: {
                TaskSubtask: {
                  id: mockField("id"),
                },
              },
            }),
            drafts: mockAliasedField("drafts", "subtasks", {
              args: { where: { isPublished: false } },
              fieldsByTypeName: {
                TaskSubtask: {
                  id: mockField("id"),
                  code: mockField("code"),
                },
              },
            }),
          },
        },
      });

      const result = parseGraphqlInfo(mockInfo);

      expect(result).toEqual({
        populate: {
          published: {
            fieldName: "subtasks",
            args: { where: { isPublished: true } },
            fields: ["id"],
          },
          drafts: {
            fieldName: "subtasks",
            args: { where: { isPublished: false } },
            fields: ["id", "code"],
          },
        },
      });
    });

    it("puts aliased scalar fields into populate", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          Task: {
            taskName: mockAliasedField("taskName", "title"),
          },
        },
      });

      const result = parseGraphqlInfo(mockInfo);

      expect(result).toEqual({
        populate: {
          taskName: {
            fieldName: "title",
          },
        },
      });
    });
  });

  describe("fieldName parameter", () => {
    it("extracts sub-fields when fieldName is provided", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          TaskCreatePayload: {
            task: mockField("task", {
              fieldsByTypeName: {
                Task: {
                  id: mockField("id"),
                  title: mockField("title"),
                  subtasks: mockField("subtasks", {
                    args: { first: 5 },
                    fieldsByTypeName: {
                      TaskSubtask: {
                        code: mockField("code"),
                      },
                    },
                  }),
                },
              },
            }),
            userErrors: mockField("userErrors", {
              fieldsByTypeName: {
                UserError: {
                  field: mockField("field"),
                  message: mockField("message"),
                },
              },
            }),
          },
        },
      });

      const result = parseGraphqlInfo(mockInfo, "task");

      expect(result).toEqual({
        fields: ["id", "title"],
        populate: {
          subtasks: {
            args: { first: 5 },
            fields: ["code"],
          },
        },
      });
    });

    it("returns empty object when fieldName not found", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          TaskCreatePayload: {
            task: mockField("task", {
              fieldsByTypeName: {
                Task: {
                  id: mockField("id"),
                },
              },
            }),
          },
        },
      });

      const result = parseGraphqlInfo(mockInfo, "nonexistent");

      expect(result).toEqual({});
    });

    it("extracts sub-fields by schema field name when the field is aliased", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          TaskCreatePayload: {
            createdTask: mockAliasedField("createdTask", "task", {
              fieldsByTypeName: {
                Task: {
                  id: mockField("id"),
                },
              },
            }),
          },
        },
      });

      const result = parseGraphqlInfo(mockInfo, "task");

      expect(result).toEqual({ fields: ["id"] });
    });

    it("preserves sub-fields in separate branches for every alias", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          TaskCreatePayload: {
            primaryTask: mockAliasedField("primaryTask", "task", {
              fieldsByTypeName: {
                Task: {
                  id: mockField("id"),
                },
              },
            }),
            secondaryTask: mockAliasedField("secondaryTask", "task", {
              fieldsByTypeName: {
                Task: {
                  title: mockField("title"),
                },
              },
            }),
          },
        },
      });

      const branches = getGraphqlQueryBranches(parseGraphqlInfo(mockInfo, "task"));

      expect(branches).toEqual([
        { responseKey: "primaryTask", query: { fields: ["id"] } },
        { responseKey: "secondaryTask", query: { fields: ["title"] } },
      ]);
    });

    it("preserves unaliased and aliased selections as separate branches", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          TaskCreatePayload: {
            task: mockField("task", {
              fieldsByTypeName: {
                Task: {
                  id: mockField("id"),
                },
              },
            }),
            createdTask: mockAliasedField("createdTask", "task", {
              fieldsByTypeName: {
                Task: {
                  title: mockField("title"),
                },
              },
            }),
          },
        },
      });

      const branches = getGraphqlQueryBranches(parseGraphqlInfo(mockInfo, "task"));

      expect(branches).toEqual([
        { responseKey: "task", query: { fields: ["id"] } },
        { responseKey: "createdTask", query: { fields: ["title"] } },
      ]);
    });

    it("preserves nested selections in separate alias branches", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          TaskCreatePayload: {
            primaryTask: mockAliasedField("primaryTask", "task", {
              fieldsByTypeName: {
                Task: {
                  subtasks: mockField("subtasks", {
                    fieldsByTypeName: {
                      TaskSubtask: {
                        id: mockField("id"),
                      },
                    },
                  }),
                },
              },
            }),
            secondaryTask: mockAliasedField("secondaryTask", "task", {
              fieldsByTypeName: {
                Task: {
                  subtasks: mockField("subtasks", {
                    fieldsByTypeName: {
                      TaskSubtask: {
                        title: mockField("title"),
                      },
                    },
                  }),
                },
              },
            }),
          },
        },
      });

      const branches = getGraphqlQueryBranches(parseGraphqlInfo(mockInfo, "task"));

      expect(branches).toEqual([
        {
          responseKey: "primaryTask",
          query: {
            populate: {
              subtasks: { fields: ["id"] },
            },
          },
        },
        {
          responseKey: "secondaryTask",
          query: {
            populate: {
              subtasks: { fields: ["title"] },
            },
          },
        },
      ]);
    });

    it("preserves different args in separate alias branches", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          TaskCreatePayload: {
            short: mockAliasedField("short", "task", {
              fieldsByTypeName: {
                Task: {
                  subtasks: mockField("subtasks", {
                    args: { first: 1 },
                    fieldsByTypeName: {
                      TaskSubtask: { id: mockField("id") },
                    },
                  }),
                },
              },
            }),
            long: mockAliasedField("long", "task", {
              fieldsByTypeName: {
                Task: {
                  subtasks: mockField("subtasks", {
                    args: { first: 2 },
                    fieldsByTypeName: {
                      TaskSubtask: { id: mockField("id") },
                    },
                  }),
                },
              },
            }),
          },
        },
      });

      const query = parseGraphqlInfo(mockInfo, "task");
      const branches = getGraphqlQueryBranches(query);

      expect(branches).toHaveLength(2);
      expect(branches[0]).toMatchObject({
        responseKey: "short",
        query: { populate: { subtasks: { args: { first: 1 } } } },
      });
      expect(branches[1]).toMatchObject({
        responseKey: "long",
        query: { populate: { subtasks: { args: { first: 2 } } } },
      });
    });
  });

  describe("merging fields from multiple types (union/interface)", () => {
    it("merges fields from all types in fieldsByTypeName", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          Task: {
            id: mockField("id"),
            title: mockField("title"),
          },
          ExternalTask: {
            downloadUrl: mockField("downloadUrl"),
          },
          InternalTask: {
            weight: mockField("weight"),
          },
        },
      });

      const result = parseGraphqlInfo(mockInfo);

      expect(result).toEqual({
        fields: ["id", "title", "downloadUrl", "weight"],
      });
    });
  });

  describe("edge cases", () => {
    it("handles empty fieldsByTypeName", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {},
      });

      const result = parseGraphqlInfo(mockInfo);

      expect(result).toEqual({});
    });

    it("handles field with empty args object", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          Task: {
            id: mockField("id"),
            subtasks: mockField("subtasks", { args: {} }),
          },
        },
      });

      const result = parseGraphqlInfo(mockInfo);

      // subtasks has no args and no children, so it goes to fields
      expect(result).toEqual({
        fields: ["id", "subtasks"],
      });
    });

    it("handles field with empty children", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          Task: {
            id: mockField("id"),
            subtasks: mockField("subtasks", { fieldsByTypeName: {} }),
          },
        },
      });

      const result = parseGraphqlInfo(mockInfo);

      expect(result).toEqual({
        fields: ["id", "subtasks"],
      });
    });

    it("omits undefined fields and populate when empty", () => {
      mockParseResolveInfo.mockReturnValue({
        fieldsByTypeName: {
          Task: {
            subtasks: mockField("subtasks", {
              args: { first: 10 },
            }),
          },
        },
      });

      const result = parseGraphqlInfo(mockInfo);

      // No scalar fields, so fields should be undefined
      expect(result).toEqual({
        populate: {
          subtasks: {
            args: { first: 10 },
          },
        },
      });
      expect(result.fields).toBeUndefined();
    });
  });
});
