import { PreloadNotFoundError, TypePolicy } from "@zaytra/graphql-resolver";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { Project } from "../../repositories/project/ProjectRepository.js";
import type { ProjectSettingsSnapshot } from "../../repositories/projectSettings/ProjectSettingsRepository.js";
import type { LocaleCode } from "@zaytra/reference-data";
import { BaseResolver } from "./BaseResolver.js";

export { BaseResolver };

export type ProjectAuthorizationDomain = "org" | `project:${string}`;

export interface ProjectResolverInput {
  id: string;
  organizationId: string;
  authorizationDomain?: ProjectAuthorizationDomain;
}

/**
 * Project type resolver - resolves Project GraphQL type from stable project identity.
 */
@TypePolicy<ProjectResolver>({
  organizationId: (resolver) => resolver.$props.organizationId,
  domain: (resolver) => resolver.$props.authorizationDomain ?? `project:${resolver.$props.id}`,
  resource: "project.profile",
  action: "read",
  onDeny: "null",
})
export class ProjectResolver extends BaseResolver<ProjectResolverInput, Project> {
  private settingsPromise?: Promise<ProjectSettingsSnapshot>;

  async $preload() {
    const project = await this.$ctx.loaders.project.load(this.$props.id);
    if (!project || project.organizationId !== this.$props.organizationId) {
      throw new PreloadNotFoundError(`Project with ID ${this.$props.id} not found`);
    }
    return project;
  }

  id() {
    return encodeGlobalIdByType(this.$props.id, GlobalIdEntity.Project);
  }

  async name() {
    return this.$get("name");
  }

  async organization() {
    const organizationId = await this.$get("organizationId");
    return {
      __typename: "Organization" as const,
      id: encodeGlobalIdByType(organizationId, GlobalIdEntity.Organization),
    };
  }

  async membership() {
    return {
      __typename: "Membership" as const,
      domain: `project:${this.$props.id}`,
      organizationId: await this.$get("organizationId"),
    };
  }

  async displayName() {
    return this.$get("displayName");
  }

  async status() {
    const status = await this.$get("status");
    return status.toUpperCase();
  }

  async timezone() {
    return this.$get("timezone");
  }

  async email() {
    return this.$get("email");
  }

  async defaultLocale() {
    return this.$get("defaultLocale");
  }

  async contactDetails() {
    const [project, settings] = await Promise.all([this.$data, this.loadSettings()]);
    return {
      name: project.displayName,
      slug: project.name,
      email: project.email,
      phoneNumbers: settings.phones.map(({ phoneNumber }) => phoneNumber),
    };
  }

  async address() {
    const { address } = await this.loadSettings();
    if (!address) {
      return null;
    }

    return {
      companyName: address.companyName,
      countryCode: address.countryCode,
      addressLine1: address.addressLine1,
      addressLine2: address.addressLine2,
      city: address.city,
      administrativeArea: address.administrativeArea,
      postalCode: address.postalCode,
    };
  }

  async brand() {
    const { brand, socialLinks } = await this.loadSettings();
    return {
      defaultLogo: this.fileReference(brand?.defaultLogoMediaId ?? null),
      squareLogo: this.fileReference(brand?.squareLogoMediaId ?? null),
      coverImage: this.fileReference(brand?.coverImageMediaId ?? null),
      primaryColor: brand?.primaryColor ?? "#1677FF",
      secondaryColor: brand?.secondaryColor ?? "#101112",
      slogan: brand?.slogan ?? null,
      shortDescription: brand?.shortDescription ?? null,
      socialLinks: socialLinks.map(({ platform, url }) => ({ platform, url })),
    };
  }

  async defaults() {
    const project = await this.$data;
    return {
      timezone: project.timezone,
    };
  }

  async createdAt() {
    return this.$get("createdAt");
  }

  async updatedAt() {
    return this.$get("updatedAt");
  }

  async locales(): Promise<LocaleCode[]> {
    return this.$get("locales");
  }

  async languageSettings() {
    const languages = await this.$ctx.kernel.repository.locale.findByProjectId(this.$props.id);
    const names = new Intl.DisplayNames(["en"], { type: "language" });
    return languages.map(({ code, isActive }) => ({
      code,
      isActive,
      name: names.of(code) ?? code,
    }));
  }

  private loadSettings(): Promise<ProjectSettingsSnapshot> {
    this.settingsPromise ??= this.$ctx.kernel.repository.projectSettings.findByProjectId(
      this.$props.id,
    );
    return this.settingsPromise;
  }

  private fileReference(fileId: string | null) {
    if (!fileId) {
      return null;
    }
    return {
      __typename: "File" as const,
      id: encodeGlobalIdByType(fileId, GlobalIdEntity.File),
    };
  }
}

@TypePolicy<ProjectOrganizationResolver>({
  organizationId: (resolver) => resolver.$props.organizationId,
  domain: "org",
  resource: "org.projects",
  action: "read",
  onDeny: "null",
})
export class ProjectOrganizationResolver extends ProjectResolver {}
