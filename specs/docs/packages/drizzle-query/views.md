---
tags:
  - drizzle-query
  - views
  - aggregation
  - computed-columns
related:
  - drizzle-query/index
  - drizzle-query/joins
  - drizzle-query/query-builder
---

# View support

Query Drizzle views with computed columns and with tables joined to views.

## Overview

`@zaytra/drizzle-query` fully supports Drizzle ORM views, including:

- Materialized and non-materialized views
- Computed/aggregated columns
- Joining tables to views
- Filtering and sorting on view columns

## Creating Views with Drizzle

### Basic View

```typescript
import { pgView, sql } from "drizzle-orm/pg-core";

const documentStatsView = pgView("document_stats_view").as((qb) =>
  qb
    .select({
      documentId: worklogLines.documentId,
      totalPoints: sql<number>`SUM(${worklogLines.points})`.as("total_points"),
      effort: sql<number>`SUM(${worklogLines.points} * ${worklogLines.duration})`.as("effort"),
      worklogCount: sql<number>`COUNT(DISTINCT ${worklogLines.worklogId})`.as("worklog_count"),
    })
    .from(worklogLines)
    .groupBy(worklogLines.documentId),
);
```

### View with Joins

```typescript
const documentSummaryView = pgView("document_summary_view").as((qb) =>
  qb
    .select({
      documentId: documents.id,
      documentTitle: documents.title,
      folderName: folders.name,
      averageScore: sql<number>`AVG(${comments.score})`.as("average_score"),
      commentCount: sql<number>`COUNT(${comments.id})`.as("comment_count"),
    })
    .from(documents)
    .leftJoin(folders, eq(documents.folderId, folders.id))
    .leftJoin(comments, eq(comments.documentId, documents.id))
    .groupBy(documents.id, documents.title, folders.name),
);
```

### Materialized View

```typescript
const activityReportView = pgMaterializedView("activity_report_mv").as((qb) =>
  qb
    .select({
      date: sql<string>`DATE(${worklogs.createdAt})`.as("date"),
      totalWorklogs: sql<number>`COUNT(*)`.as("total_worklogs"),
      totalEffort: sql<number>`SUM(${worklogs.total})`.as("total_effort"),
      averageWorklogValue: sql<number>`AVG(${worklogs.total})`.as("average_worklog_value"),
    })
    .from(worklogs)
    .where(eq(worklogs.status, "completed"))
    .groupBy(sql`DATE(${worklogs.createdAt})`),
);
```

## Querying Views

### Basic View Query

```typescript
import { createQuery } from "@zaytra/drizzle-query";

// Create query from view (auto-discovers columns)
const statsQuery = createQuery(documentStatsView);

// Execute with filters
const results = await statsQuery.execute(db, {
  select: ["documentId", "totalPoints", "effort"],
  where: { totalPoints: { _gte: 100 } },
  order: [{ field: "effort", direction: "desc" }],
  limit: 20,
});
```

### With Explicit Fields

```typescript
const statsQuery = createQuery(documentStatsView, {
  documentId: field(documentStatsView.documentId),
  totalPoints: field(documentStatsView.totalPoints),
  effort: field(documentStatsView.effort),
  worklogCount: field(documentStatsView.worklogCount),
});
```

## Joining Tables to Views

### Table → View Join

```typescript
// View for document stats
const statsQuery = createQuery(documentStatsView, {
  documentId: field(documentStatsView.documentId),
  totalPoints: field(documentStatsView.totalPoints),
  effort: field(documentStatsView.effort),
});

// Documents with stats from view
const documentsWithStats = createQuery(documents, {
  id: field(documents.id),
  code: field(documents.code),
  title: field(documents.title),
  duration: field(documents.duration),
  // Join to view
  stats: field(documents.id).leftJoin(statsQuery, documentStatsView.documentId),
});

// Query with view data
const results = await documentsWithStats.execute(db, {
  select: ["id", "code", "title", "stats.totalPoints", "stats.effort"],
  where: {
    stats: { totalPoints: { _gte: 50 } },
  },
  order: [{ field: "stats.effort", direction: "desc" }],
});
```

### View → Table Join

```typescript
// Stats view that joins back to documents
const enrichedStatsQuery = createQuery(documentStatsView, {
  documentId: field(documentStatsView.documentId),
  totalPoints: field(documentStatsView.totalPoints),
  effort: field(documentStatsView.effort),
  // Join to documents table
  document: field(documentStatsView.documentId).leftJoin(documentQuery, documents.id),
});

// Query with document details
const results = await enrichedStatsQuery.execute(db, {
  select: [
    "documentId",
    "totalPoints",
    "effort",
    "document.code",
    "document.title",
    "document.folder.name",
  ],
  where: {
    document: { status: "active" },
  },
});
```

## Aggregation Patterns

### Top Contributors

```typescript
const topContributors = await statsQuery.execute(db, {
  select: ["documentId", "totalPoints", "effort"],
  order: [{ field: "totalPoints", direction: "desc" }],
  limit: 10,
});
```

### Effort by Folder

```typescript
const folderActivityView = pgView("folder_activity_view").as((qb) =>
  qb
    .select({
      folderId: documents.folderId,
      totalEffort: sql<number>`SUM(${worklogLines.points} * ${worklogLines.duration})`.as(
        "total_effort",
      ),
      documentCount: sql<number>`COUNT(DISTINCT ${documents.id})`.as("document_count"),
    })
    .from(worklogLines)
    .innerJoin(documents, eq(worklogLines.documentId, documents.id))
    .groupBy(documents.folderId),
);

const folderActivityQuery = createQuery(folderActivityView, {
  folderId: field(folderActivityView.folderId),
  totalEffort: field(folderActivityView.totalEffort),
  documentCount: field(folderActivityView.documentCount),
  // Join to get folder details
  folder: field(folderActivityView.folderId).leftJoin(folderQuery, folders.id),
});

const results = await folderActivityQuery.execute(db, {
  select: ["folder.name", "totalEffort", "documentCount"],
  order: [{ field: "totalEffort", direction: "desc" }],
});
```

### Time-based Reports

```typescript
const dailyActivityView = pgView("daily_activity_view").as((qb) =>
  qb
    .select({
      date: sql<string>`DATE(${worklogs.createdAt})`.as("date"),
      worklogCount: sql<number>`COUNT(*)`.as("worklog_count"),
      effort: sql<number>`SUM(${worklogs.total})`.as("effort"),
      averageWorklogValue: sql<number>`AVG(${worklogs.total})`.as("avg_sprint_value"),
    })
    .from(worklogs)
    .where(eq(worklogs.status, "completed"))
    .groupBy(sql`DATE(${worklogs.createdAt})`),
);

const dailyActivityQuery = createQuery(dailyActivityView);

// Last 30 days
const results = await dailyActivityQuery.execute(db, {
  where: {
    date: { _gte: thirtyDaysAgo },
  },
  order: [{ field: "date", direction: "desc" }],
});
```

## Full example

```typescript
import { createQuery, field } from "@zaytra/drizzle-query";
import { pgView, sql, eq } from "drizzle-orm/pg-core";

// Define aggregation view
const quotaStatsView = pgView("quota_stats_view").as((qb) =>
  qb
    .select({
      documentId: quotaLevels.documentId,
      totalQuota: sql<number>`SUM(${quotaLevels.available})`.as("total_quota"),
      reservedQuota: sql<number>`SUM(${quotaLevels.reserved})`.as("reserved_quota"),
      regionCount: sql<number>`COUNT(DISTINCT ${quotaLevels.regionId})`.as("region_count"),
    })
    .from(quotaLevels)
    .groupBy(quotaLevels.documentId),
);

// Query for the view
const quotaStatsQuery = createQuery(quotaStatsView, {
  documentId: field(quotaStatsView.documentId),
  totalQuota: field(quotaStatsView.totalQuota),
  reservedQuota: field(quotaStatsView.reservedQuota),
  regionCount: field(quotaStatsView.regionCount),
});

// Documents with quota from view
const documentsQuery = createQuery(documents, {
  id: field(documents.id),
  code: field(documents.code),
  title: field(documents.title),
  duration: field(documents.duration),
  status: field(documents.status),
  folder: field(documents.folderId).leftJoin(folderQuery, folders.id),
  quota: field(documents.id).leftJoin(quotaStatsQuery, quotaStatsView.documentId),
}).defaultOrder({ field: "createdAt", direction: "desc" });

// Complex query combining table and view data
const results = await documentsQuery.execute(db, {
  select: [
    "id",
    "code",
    "title",
    "duration",
    "folder.name",
    "quota.totalQuota",
    "quota.reservedQuota",
  ],
  where: {
    status: "active",
    quota: {
      totalQuota: { _gt: 0 },
      reservedQuota: { _lt: 100 },
    },
    folder: { slug: "engineering" },
  },
  order: [{ field: "quota.totalQuota", direction: "desc" }],
  limit: 50,
});
```

## Performance Considerations

### Materialized Views

Use materialized views for expensive aggregations:

```typescript
// Refresh materialized view
await db.execute(sql`REFRESH MATERIALIZED VIEW CONCURRENTLY activity_report_mv`);
```

### Indexing Views

Create indexes on the view columns used in filters:

```sql
CREATE INDEX idx_document_stats_document_id
  ON document_stats_view(document_id);

CREATE INDEX idx_document_stats_effort
  ON document_stats_view(effort DESC);
```

### Query Hints

For complex views, use query hints:

```typescript
const results = await db.execute(
  sql`/*+ IndexScan(document_stats_view) */ ${statsQuery.getSql({ limit: 10 })}`,
);
```

## Related documentation

- [[specs/docs/packages/drizzle-query/index]] — Package overview
- [[specs/docs/packages/drizzle-query/joins]] — Join definitions
- [[specs/docs/packages/drizzle-query/query-builder]] — Query configuration
