---
tags:
  - architecture
  - multi-tenancy
  - security
related:
  - specs/docs/architecture/overview
  - specs/docs/architecture/service-boundaries
---

# Multi-tenancy

Data isolation and support for multiple projects in Zaytra.

## Overview

Zaytra is a multi-tenant platform: one installation serves several projects. Each project's data
must be fully isolated from the data of other projects.

## Tenancy model

```
┌─────────────────────────────────────────────────────────┐
│                    Organization                          │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐     │
│  │   Project A   │  │   Project B   │  │   Project C   │     │
│  │  (fashion)  │  │   (tech)    │  │   (food)    │     │
│  │             │  │             │  │             │     │
│  │ - Roles     │  │ - Roles     │  │ - Roles     │     │
│  │ - Files     │  │ - Files     │  │ - Files     │     │
│  │ - Apps      │  │ - Apps      │  │ - Apps      │     │
│  └─────────────┘  └─────────────┘  └─────────────┘     │
└─────────────────────────────────────────────────────────┘
```

**Hierarchy:**

- **Organization** — a company or team (for example, "Acme Corp");
- **Project** — an individual project (for example, "Acme Fashion", "Acme Tech");
- **User** — may belong to an organization and have role-based access to several projects.

## Project resolution

Project-scoped requests must identify a target project. Organization-wide operations such as
creation can run before a project is selected.

### Admin API

```http
POST /graphql HTTP/1.1
Host: admin.zaytra.io
X-Project-Name: acme-fashion
Authorization: Bearer <token>
```

### Resolution flow

The gateway asks IAM to resolve the requested name and verified session. IAM looks up the
non-deleted `iam.project` and its parent, checks any supplied organization and evaluates access. The
signed Admin context carries `id`, `organizationId`, `name` and `displayName` for the selected
project. Domain operations use the stable IDs. They never reselect a project by a stale name or
infer existence from a role assignment.

IAM owns the three lifecycle workflows. Creating a project also creates its system roles and
administrator assignment. Deletion closes that domain in the same transaction. Deleting the parent
organization closes all of its projects including inactive ones. Media closure and lifecycle
publication continue after commit.

## Data isolation

### Project entities

Most entities belong to a specific project:

```typescript
// Repository automatically filters by projectId
class DocumentRepository {
  async findMany(ctx: ServiceContext) {
    return this.db.document
      .where({ projectId: ctx.project.id }) // Auto-injected
      .findMany();
  }
}
```

**Project entities:**

- Media assets
- Notification definitions and templates
- App installations

### Global entities

Some entities are shared by all projects:

**Organization level:**

- Users (belong to organization)
- Roles and permissions
- Organization settings

**System level:**

- Locale definitions (`@zaytra/reference-data`)
- Bundled App manifests

### Schema design

```sql
-- Project-scoped table
CREATE TABLE documents (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id),
  title VARCHAR(255) NOT NULL,
  -- ...
  UNIQUE (project_id, id)
);

-- Every relation inside a project-scoped aggregate carries the tenant key.
CREATE TABLE document_versions (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id),
  document_id UUID NOT NULL,
  title VARCHAR(255) NOT NULL,
  FOREIGN KEY (project_id, document_id)
    REFERENCES documents(project_id, id),
  UNIQUE (project_id, id)
);

-- Index for tenant isolation
CREATE INDEX idx_documents_project ON documents(project_id);
CREATE INDEX idx_document_versions_project ON document_versions(project_id);

-- Global table (no project_id)
CREATE TABLE locales (
  code VARCHAR(16) PRIMARY KEY,
  name VARCHAR(100) NOT NULL
);
```

## Access control

### Project access

Users can access only the projects they have permission for:

```typescript
// Middleware checks project access
async function validateProjectAccess(ctx: ServiceContext) {
  const hasAccess = await casbin.enforce(ctx.user.id, ctx.project.id, "read");
  if (!hasAccess) throw new UnauthorizedError();
}
```

### Cross-project queries

**Not allowed:** a request for Project A cannot access the data of Project B.

```typescript
// This would fail - projectId mismatch
await documentRepository.findById(
  documentIdFromProjectB,
  contextForProjectA, // Will return null or throw
);
```

### Organization-level views

Admin users can see aggregated data across all projects of an organization:

```graphql
# Organization-level query (special permission required)
query OrganizationStats {
  organization {
    projects {
      name
      localeCount
      memberCount
    }
  }
}
```

## Security considerations

### Defense in depth

1. **Gateway level** — validating the project header;
2. **Service level** — the ServiceContext holds the validated project;
3. **Repository level** — automatic filtering by projectId;
4. **Database level** — row-level security (optional).

### Common vulnerabilities

**IDOR (Insecure Direct Object Reference):**

```typescript
// BAD: Direct ID access without project check
const document = await db.document.findById(input.documentId);

// GOOD: Always include project context
const document = await db.document
  .where({ id: input.documentId, projectId: ctx.project.id })
  .findFirst();
```

**Mass Assignment:**

```typescript
// BAD: Accepting projectId from input
await db.document.create({ ...input });

// GOOD: Override projectId from context
await db.document.create({
  ...input,
  projectId: ctx.project.id, // Always from context
});
```

## See also

- [[specs/docs/architecture/overview]] — Top-level architecture
- [[specs/docs/architecture/service-boundaries]] — Service ownership
- [[specs/docs/packages/service-runtime/kernel]] — ServiceContext implementation
