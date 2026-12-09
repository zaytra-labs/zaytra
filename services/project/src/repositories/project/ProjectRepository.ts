import {
  Cacheable,
  getCache,
  projectTags,
  Invalidates,
  InvalidationScope,
  type CacheableOptions,
} from "@zaytra/cache";
import { projectByName, projectById, projectConnection } from "../../cache/queries.js";
import { projectListTags } from "../../cache/tags.js";
import { and, eq, inArray, isNull } from "drizzle-orm";
import {
  createQuery,
  createRelayQuery,
  InvalidCursorError,
  type InferRelayInput,
  type PageInfo,
} from "@zaytra/drizzle-query";
import { Transactional, ReadOnly } from "@zaytra/service-runtime";
import { BaseRepository } from "../BaseRepository.js";
import {
  project,
  locale,
  type ProjectRecord,
  type ProjectStatus,
  type LocaleCode,
} from "../models/index.js";

/**
 * Project with loaded active locales - main Project type used throughout the app
 */
export interface Project extends ProjectRecord {
  /** Active locale codes configured for this project. */
  locales: LocaleCode[];
}

export interface ProjectQueryInput {}

export interface ProjectConnectionResult {
  edges: Array<{ cursor: string; nodeId: string }>;
  pageInfo: PageInfo;
  totalCount: number;
}

export const projectRelayQuery = createRelayQuery(
  createQuery(project).include(["id"]).maxLimit(100).defaultLimit(20),
  { name: "project.project", tieBreaker: "id" },
);

export type ProjectRelayInput = InferRelayInput<typeof projectRelayQuery>;

export type ProjectConnectionScope =
  { kind: "organization" } | { kind: "project"; projectId: string } | { kind: "none" };

const projectConnectionOrder: NonNullable<ProjectRelayInput["orderBy"]> = [
  { field: "createdAt", direction: "asc" },
];

/**
 * Validate the public Relay arguments, including cursor shape and sort metadata,
 * without issuing a database query or requiring a resolved tenant scope.
 */
export function validateProjectRelayInput(args: ProjectRelayInput): void {
  // getSql performs the remaining limit, cursor encoding/type, and cursor
  // ordering validation without reading the database. A deliberately stable
  // placeholder filter lets this boundary validate cursor structure before
  // organizationId is decoded; validateProjectRelayScope checks the effective set later.
  projectRelayQuery.getSql({
    ...args,
    scope: { id: { _is: null } },
    orderBy: projectConnectionOrder,
    filters: { validation: "project.project" },
  });
}

/** Validate that a structurally valid cursor was issued for this effective set. */
export function validateProjectRelayScope(
  organizationId: string,
  scope: ProjectConnectionScope,
  args: ProjectRelayInput,
): void {
  const { meta } = projectRelayQuery.getSql(projectConnectionInput(organizationId, scope, args));
  if (meta.filtersChanged) {
    throw new InvalidCursorError("Cursor does not belong to the current authorization scope");
  }
}

export interface CreateProjectData {
  id: string;
  organizationId: string;
  /** URL-friendly identifier (e.g., "my-project") */
  name: string;
  /** Human-readable display name (e.g., "My Project") */
  displayName: string;
  locales: LocaleCode[];
  status?: ProjectStatus;
  timezone?: string;
  email?: string | null;
}

export interface UpdateProjectData {
  displayName?: string;
  name?: string;
  email?: string | null;
  timezone?: string;
  locales?: LocaleCode[];
  defaultLocale?: LocaleCode;
}

export class ProjectRepository extends BaseRepository {
  /**
   * Load active locales for a project and attach them to the project object
   */
  private async loadLocales(projectRecord: ProjectRecord): Promise<Project> {
    const activeLocales = await this.connection
      .select({ code: locale.code })
      .from(locale)
      .where(and(eq(locale.projectId, projectRecord.id), eq(locale.isActive, true)));

    return {
      ...projectRecord,
      locales: activeLocales.map(({ code }) => code),
    };
  }

  /**
   * Create a new project with locales.
   */
  @Transactional()
  @Invalidates(({ args }: { args: [CreateProjectData]; result: unknown }) => [
    projectTags.project(args[0].id),
    projectTags.projectName(args[0].name),
    projectListTags.organizationProjects(args[0].organizationId),
  ])
  async create(data: CreateProjectData): Promise<ProjectRecord> {
    const now = new Date();
    const defaultLocale = data.locales[0];

    // 1. Create locale records first (required by project FK)
    for (const localeCode of data.locales) {
      await this.connection.insert(locale).values({
        projectId: data.id,
        code: localeCode,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
    }

    // 2. Create project (locale FK references now exist)
    const [result] = await this.connection
      .insert(project)
      .values({
        id: data.id,
        organizationId: data.organizationId,
        externalSystem: null,
        externalId: null,
        name: data.name,
        displayName: data.displayName,
        status: data.status ?? "active",
        timezone: data.timezone ?? "UTC",
        email: data.email ?? null,
        defaultLocale,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      })
      .returning();

    return result;
  }

  @ReadOnly()
  @Cacheable(projectById, (id: string, organizationId?: string) => ({ id, organizationId }))
  async findById(
    id: string,
    organizationId?: string,
    _options?: CacheableOptions,
  ): Promise<Project | null> {
    const conditions = and(
      eq(project.id, id),
      isNull(project.deletedAt),
      organizationId ? eq(project.organizationId, organizationId) : undefined,
    );

    const [result] = await this.connection.select().from(project).where(conditions);

    if (!result) {
      return null;
    }

    return this.loadLocales(result);
  }

  /**
   * Lock a project row for locale/settings invariants within an existing
   * transaction. Callers must enter through @Transactional().
   */
  @ReadOnly()
  async findByIdForUpdate(id: string): Promise<ProjectRecord | null> {
    const [result] = await this.connection
      .select()
      .from(project)
      .where(and(eq(project.id, id), isNull(project.deletedAt)))
      .for("update");

    return result ?? null;
  }

  /**
   * Find project by name (URL-friendly identifier)
   */
  @ReadOnly()
  @Cacheable(projectByName, (name: string) => name)
  async findByName(name: string, _options?: CacheableOptions): Promise<Project | null> {
    const [result] = await this.connection
      .select()
      .from(project)
      .where(and(eq(project.name, name), isNull(project.deletedAt)));

    if (!result) {
      return null;
    }
    await getCache().depend(projectTags.project(result.id));
    return this.loadLocales(result);
  }

  @ReadOnly()
  async getByIds(ids: readonly string[], organizationId?: string): Promise<Project[]> {
    if (ids.length === 0) {
      return [];
    }
    const results = await this.connection
      .select()
      .from(project)
      .where(
        and(
          inArray(project.id, [...ids]),
          organizationId ? eq(project.organizationId, organizationId) : undefined,
          isNull(project.deletedAt),
        ),
      );
    return Promise.all(results.map((item) => this.loadLocales(item)));
  }

  @ReadOnly()
  @Cacheable(
    projectConnection,
    (organizationId: string, scope: ProjectConnectionScope, args: ProjectRelayInput) => ({
      organizationId,
      scope,
      args,
    }),
  )
  async getConnection(
    organizationId: string,
    scope: ProjectConnectionScope,
    args: ProjectRelayInput,
    _options?: CacheableOptions,
  ): Promise<ProjectConnectionResult> {
    const input = projectConnectionInput(organizationId, scope, args);
    validateProjectRelayScope(organizationId, scope, args);

    if (scope.kind === "none") {
      return {
        edges: [],
        pageInfo: {
          hasNextPage: false,
          hasPreviousPage: false,
          startCursor: null,
          endCursor: null,
        },
        totalCount: 0,
      };
    }

    const [result, totalCount] = await Promise.all([
      projectRelayQuery.execute(this.connection, input),
      projectRelayQuery.count(this.connection, { where: input.where, scope: input.scope }),
    ]);
    if (result.filtersChanged) {
      throw new InvalidCursorError("Cursor does not belong to the current authorization scope");
    }

    return {
      edges: result.edges.map(({ cursor, node }) => ({ cursor, nodeId: node.id })),
      pageInfo: result.pageInfo,
      totalCount,
    };
  }

  @Transactional()
  @Invalidates(
    ({
      args: [id],
      result,
    }: {
      args: [string, UpdateProjectData];
      result: { project: Project; previousName: string } | null;
    }) => [
      projectTags.project(id),
      ...(result
        ? [
            projectTags.projectName(result.previousName),
            projectTags.projectName(result.project.name),
          ]
        : []),
    ],
  )
  async update(
    id: string,
    data: UpdateProjectData,
  ): Promise<{ project: Project; previousName: string } | null> {
    const now = new Date();

    if (data.locales !== undefined) {
      await this.connection
        .update(locale)
        .set({ isActive: false, updatedAt: now })
        .where(eq(locale.projectId, id));

      if (data.locales.length > 0) {
        await this.connection
          .insert(locale)
          .values(
            data.locales.map((code) => ({
              projectId: id,
              code,
              isActive: true,
              createdAt: now,
              updatedAt: now,
            })),
          )
          .onConflictDoUpdate({
            target: [locale.projectId, locale.code],
            set: { isActive: true, updatedAt: now },
          });
      }
    }

    const updateData: Record<string, unknown> = {
      updatedAt: now,
    };

    if (data.name !== undefined) {
      updateData.name = data.name;
    }
    if (data.displayName !== undefined) {
      updateData.displayName = data.displayName;
    }
    if (data.email !== undefined) {
      updateData.email = data.email;
    }
    if (data.timezone !== undefined) {
      updateData.timezone = data.timezone;
    }
    if (data.defaultLocale !== undefined) {
      updateData.defaultLocale = data.defaultLocale;
    }

    const old = this.connection
      .select({ id: project.id, name: project.name })
      .from(project)
      .where(and(eq(project.id, id), isNull(project.deletedAt)))
      .for("update")
      .as("previous_project");
    const [result] = await this.connection
      .update(project)
      .set(updateData)
      .from(old)
      .where(eq(project.id, old.id))
      .returning({ project, previousName: old.name });
    if (!result) return null;
    return { project: await this.loadLocales(result.project), previousName: result.previousName };
  }

  @Transactional()
  async delete(id: string, organizationId: string): Promise<string | null> {
    if (!InvalidationScope.active()) throw new Error("CACHE_INVALIDATION_OUTSIDE_TRANSACTION");
    const now = new Date();

    const [result] = await this.connection
      .update(project)
      .set({
        deletedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(project.id, id),
          eq(project.organizationId, organizationId),
          isNull(project.deletedAt),
        ),
      )
      .returning({ id: project.id, name: project.name });

    if (result)
      InvalidationScope.touch(
        projectTags.project(id),
        projectTags.projectName(result.name),
        projectListTags.organizationProjects(organizationId),
      );
    return result?.id ?? null;
  }
}

function projectConnectionInput(
  organizationId: string,
  scope: ProjectConnectionScope,
  args: ProjectRelayInput,
): ProjectRelayInput {
  return {
    ...args,
    first: args.first == null && args.last == null ? 20 : args.first,
    scope: {
      _and: [
        { organizationId: { _eq: organizationId } },
        { deletedAt: { _is: null } },
        ...(scope.kind === "project" ? [{ id: { _eq: scope.projectId } }] : []),
      ],
    },
    orderBy: projectConnectionOrder,
    filters: {
      organizationId,
      authorizationScope: scope.kind === "project" ? `project:${scope.projectId}` : scope.kind,
    },
  };
}
