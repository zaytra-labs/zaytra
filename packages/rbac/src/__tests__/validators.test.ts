import { describe, it, expect } from "@jest/globals";
import { validateDomainPermissions } from "../validators.js";

describe("validateDomainPermissions", () => {
  /**
   * Validation hierarchy:
   * 1. Domain must be valid ("org" or "project:<uuid>")
   * 2. Resource must be valid for that domain
   * 3. Action must be one of the unified actions: read, write, admin
   * 4. Permissions array must not be empty; each permission needs an action
   */

  // Valid UUID for testing
  const validUuid = "550e8400-e29b-41d4-a716-446655440000";
  const validProjectDomain = `project:${validUuid}`;

  describe("1. Domain validation", () => {
    it("should accept valid domain: org", () => {
      const result = validateDomainPermissions({
        domain: "org",
        permissions: [{ resource: "org.profile", action: "read" }],
      });
      expect(result.success).toBe(true);
    });

    it("should accept valid domain: project:<uuid>", () => {
      const result = validateDomainPermissions({
        domain: validProjectDomain,
        permissions: [{ resource: "project.profile", action: "read" }],
      });
      expect(result.success).toBe(true);
    });

    it("rejects a non-canonical domain when writing role permissions", () => {
      const result = validateDomainPermissions({
        domain: "project:550E8400-E29B-41D4-A716-446655440000",
        permissions: [{ resource: "project.profile", action: "read" }],
      });
      expect(result.success).toBe(false);
    });

    it("should reject plain 'project' without UUID", () => {
      const result = validateDomainPermissions({
        domain: "project",
        permissions: [{ resource: "project.profile", action: "read" }],
      });
      expect(result.success).toBe(false);
    });

    it("should reject project with invalid UUID format", () => {
      const result = validateDomainPermissions({
        domain: "project:invalid-uuid",
        permissions: [{ resource: "project.profile", action: "read" }],
      });
      expect(result.success).toBe(false);
    });

    it("should reject project with incomplete UUID", () => {
      const result = validateDomainPermissions({
        domain: "project:550e8400-e29b-41d4",
        permissions: [{ resource: "project.profile", action: "read" }],
      });
      expect(result.success).toBe(false);
    });

    it("should reject invalid domain", () => {
      const result = validateDomainPermissions({
        domain: "invalid",
        permissions: [{ resource: "org.profile", action: "read" }],
      });
      expect(result.success).toBe(false);
    });

    it("should reject missing domain", () => {
      const result = validateDomainPermissions({
        permissions: [{ resource: "org.profile", action: "read" }],
      });
      expect(result.success).toBe(false);
    });

    it("should reject empty string domain", () => {
      const result = validateDomainPermissions({
        domain: "",
        permissions: [{ resource: "org.profile", action: "read" }],
      });
      expect(result.success).toBe(false);
    });
  });

  describe("2. Resource validation for domain", () => {
    describe("org domain resources", () => {
      const validOrgResources = [
        "org.profile",
        "org.members",
        "org.roles",
        "org.projects",
        "org.access",
      ];

      it.each(validOrgResources)("should accept valid org resource: %s", (resource) => {
        const result = validateDomainPermissions({
          domain: "org",
          permissions: [{ resource, action: "read" }],
        });
        expect(result.success).toBe(true);
      });

      it("should reject project resource in org domain", () => {
        const result = validateDomainPermissions({
          domain: "org",
          permissions: [{ resource: "project.profile", action: "read" }],
        });
        expect(result.success).toBe(false);
      });

      it("should reject non-existent org resource", () => {
        const result = validateDomainPermissions({
          domain: "org",
          permissions: [{ resource: "org.nonexistent", action: "read" }],
        });
        expect(result.success).toBe(false);
      });

      it("should reject resource without domain prefix", () => {
        const result = validateDomainPermissions({
          domain: "org",
          permissions: [{ resource: "profile", action: "read" }],
        });
        expect(result.success).toBe(false);
      });
    });

    describe("project domain resources", () => {
      const validProjectResources = [
        "project.profile",
        "project.members",
        "project.roles",
        "project.access",
        "project.data",
      ];

      it.each(validProjectResources)("should accept valid project resource: %s", (resource) => {
        const result = validateDomainPermissions({
          domain: validProjectDomain,
          permissions: [{ resource, action: "read" }],
        });
        expect(result.success).toBe(true);
      });

      it("should reject org resource in project domain", () => {
        const result = validateDomainPermissions({
          domain: validProjectDomain,
          permissions: [{ resource: "org.profile", action: "read" }],
        });
        expect(result.success).toBe(false);
      });

      it("should reject non-existent project resource", () => {
        const result = validateDomainPermissions({
          domain: validProjectDomain,
          permissions: [{ resource: "project.nonexistent", action: "read" }],
        });
        expect(result.success).toBe(false);
      });
    });
  });

  describe("3. Action validation for resource", () => {
    const validActions = ["read", "write", "admin"];

    describe("org domain resources", () => {
      const orgResources = [
        "org.profile",
        "org.members",
        "org.roles",
        "org.projects",
        "org.access",
      ];

      describe.each(orgResources)("%s actions", (resource) => {
        it.each(validActions)("should accept valid action: %s", (action) => {
          const result = validateDomainPermissions({
            domain: "org",
            permissions: [{ resource, action }],
          });
          expect(result.success).toBe(true);
        });
      });

      it("should reject legacy resource-specific action (invite)", () => {
        const result = validateDomainPermissions({
          domain: "org",
          permissions: [{ resource: "org.members", action: "invite" }],
        });
        expect(result.success).toBe(false);
      });

      it("should reject legacy CRUD action (update)", () => {
        const result = validateDomainPermissions({
          domain: "org",
          permissions: [{ resource: "org.profile", action: "update" }],
        });
        expect(result.success).toBe(false);
      });

      it("should reject non-existent action", () => {
        const result = validateDomainPermissions({
          domain: "org",
          permissions: [{ resource: "org.profile", action: "nonexistent" }],
        });
        expect(result.success).toBe(false);
      });

      it("should reject action with different case", () => {
        const result = validateDomainPermissions({
          domain: "org",
          permissions: [{ resource: "org.profile", action: "READ" }],
        });
        expect(result.success).toBe(false);
      });
    });

    describe("project domain resources", () => {
      const projectResources = [
        "project.profile",
        "project.members",
        "project.roles",
        "project.access",
        "project.data",
      ];

      describe.each(projectResources)("%s actions", (resource) => {
        it.each(validActions)("should accept valid action: %s", (action) => {
          const result = validateDomainPermissions({
            domain: validProjectDomain,
            permissions: [{ resource, action }],
          });
          expect(result.success).toBe(true);
        });
      });

      it("should reject legacy CRUD action (create)", () => {
        const result = validateDomainPermissions({
          domain: validProjectDomain,
          permissions: [{ resource: "project.profile", action: "create" }],
        });
        expect(result.success).toBe(false);
      });

      it("should reject legacy resource-specific action (grant)", () => {
        const result = validateDomainPermissions({
          domain: validProjectDomain,
          permissions: [{ resource: "project.access", action: "grant" }],
        });
        expect(result.success).toBe(false);
      });
    });
  });

  describe("4. Non-empty validation", () => {
    describe("permissions array must not be empty", () => {
      it("should reject empty permissions array for org domain", () => {
        const result = validateDomainPermissions({
          domain: "org",
          permissions: [],
        });
        expect(result.success).toBe(false);
      });

      it("should reject empty permissions array for project domain", () => {
        const result = validateDomainPermissions({
          domain: validProjectDomain,
          permissions: [],
        });
        expect(result.success).toBe(false);
      });

      it("should accept single permission", () => {
        const result = validateDomainPermissions({
          domain: "org",
          permissions: [{ resource: "org.profile", action: "read" }],
        });
        expect(result.success).toBe(true);
      });

      it("should accept multiple permissions", () => {
        const result = validateDomainPermissions({
          domain: "org",
          permissions: [
            { resource: "org.profile", action: "read" },
            { resource: "org.members", action: "write" },
          ],
        });
        expect(result.success).toBe(true);
      });
    });

    describe("each permission must have a single action", () => {
      it("should reject empty action for org resource", () => {
        const result = validateDomainPermissions({
          domain: "org",
          permissions: [{ resource: "org.profile", action: "" }],
        });
        expect(result.success).toBe(false);
      });

      it("should reject empty action for project resource", () => {
        const result = validateDomainPermissions({
          domain: validProjectDomain,
          permissions: [{ resource: "project.profile", action: "" }],
        });
        expect(result.success).toBe(false);
      });

      it("should accept single action", () => {
        const result = validateDomainPermissions({
          domain: "org",
          permissions: [{ resource: "org.profile", action: "read" }],
        });
        expect(result.success).toBe(true);
      });

      it("should reject an array of actions", () => {
        const result = validateDomainPermissions({
          domain: "org",
          permissions: [{ resource: "org.members", action: ["read", "write"] }],
        });
        expect(result.success).toBe(false);
      });
    });
  });

  describe("Edge cases", () => {
    it("should reject null input", () => {
      const result = validateDomainPermissions(null);
      expect(result.success).toBe(false);
    });

    it("should reject undefined input", () => {
      const result = validateDomainPermissions(undefined);
      expect(result.success).toBe(false);
    });

    it("should reject non-object input", () => {
      const result = validateDomainPermissions("invalid");
      expect(result.success).toBe(false);
    });

    it("should reject permission with missing resource", () => {
      const result = validateDomainPermissions({
        domain: "org",
        permissions: [{ action: "read" }],
      });
      expect(result.success).toBe(false);
    });

    it("should reject permission with missing action", () => {
      const result = validateDomainPermissions({
        domain: "org",
        permissions: [{ resource: "org.profile" }],
      });
      expect(result.success).toBe(false);
    });

    it("should allow duplicate permissions (schema does not enforce uniqueness)", () => {
      const result = validateDomainPermissions({
        domain: "org",
        permissions: [
          { resource: "org.profile", action: "read" },
          { resource: "org.profile", action: "read" },
        ],
      });
      expect(result.success).toBe(true);
    });

    it("should reject if one valid action mixed with invalid action", () => {
      const result = validateDomainPermissions({
        domain: "org",
        permissions: [
          { resource: "org.profile", action: "read" },
          { resource: "org.profile", action: "invalid" },
        ],
      });
      expect(result.success).toBe(false);
    });

    it("should reject if one valid permission mixed with invalid permission", () => {
      const result = validateDomainPermissions({
        domain: "org",
        permissions: [
          { resource: "org.profile", action: "read" },
          { resource: "org.invalid", action: "read" },
        ],
      });
      expect(result.success).toBe(false);
    });

    it("should work with different valid UUIDs for project domain", () => {
      const uuids = [
        "550e8400-e29b-41d4-a716-446655440000",
        "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
        "f47ac10b-58cc-4372-a567-0e02b2c3d479",
      ];

      uuids.forEach((uuid) => {
        const result = validateDomainPermissions({
          domain: `project:${uuid}`,
          permissions: [{ resource: "project.profile", action: "read" }],
        });
        expect(result.success).toBe(true);
      });
    });
  });

  describe("Return value", () => {
    it("should return data on success", () => {
      const input = {
        domain: "org",
        permissions: [{ resource: "org.profile", action: "write" }],
      };

      const result = validateDomainPermissions(input);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toEqual(input);
      }
    });

    it("should return errors array on failure", () => {
      const result = validateDomainPermissions({
        domain: "invalid",
        permissions: [],
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(Array.isArray(result.errors)).toBe(true);
        expect(result.errors.length).toBeGreaterThan(0);
      }
    });

    it("should return meaningful error messages", () => {
      const result = validateDomainPermissions({
        domain: "project:invalid",
        permissions: [{ resource: "project.profile", action: "read" }],
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errors.some((e) => e.includes("project:<uuid>"))).toBe(true);
      }
    });
  });
});
