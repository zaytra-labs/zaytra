import type { Project } from "@zaytra/broker-contracts";
import { BaseScript } from "../../kernel/BaseScript.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** Brand values a project without saved brand settings shows, as the brand table defaults them. */
const DEFAULT_PRIMARY_COLOR = "#1677FF";
const DEFAULT_SECONDARY_COLOR = "#101112";

/**
 * Contacts, business address and brand of an active project, as notifications and other renderers
 * show them to people outside the project. A deleted or inactive project has no profile.
 */
export class GetProjectProfileScript extends BaseScript<
  Project.GetProjectProfileParams,
  Project.GetProjectProfileResult
> {
  static readonly readOnly = true;

  protected async execute(
    params: Project.GetProjectProfileParams,
  ): Promise<Project.GetProjectProfileResult> {
    if (typeof params?.projectId !== "string" || !UUID_PATTERN.test(params.projectId)) {
      throw new Error("PROJECT_PROFILE_PARAMS_INVALID");
    }
    const project = await this.repository.project.findById(params.projectId);
    if (!project || project.status !== "active") {
      return { profile: null };
    }
    const settings = await this.repository.projectSettings.findByProjectId(project.id);
    const { address, brand } = settings;
    return {
      profile: {
        id: project.id,
        organizationId: project.organizationId,
        displayName: project.displayName,
        timezone: project.timezone,
        defaultLocale: project.defaultLocale,
        locales: project.locales,
        email: project.email,
        phoneNumbers: settings.phones.map(({ phoneNumber }) => phoneNumber),
        address: address
          ? {
              companyName: address.companyName,
              countryCode: address.countryCode,
              addressLine1: address.addressLine1,
              addressLine2: address.addressLine2,
              city: address.city,
              administrativeArea: address.administrativeArea,
              postalCode: address.postalCode,
            }
          : null,
        brand: {
          primaryColor: brand?.primaryColor ?? DEFAULT_PRIMARY_COLOR,
          secondaryColor: brand?.secondaryColor ?? DEFAULT_SECONDARY_COLOR,
          slogan: brand?.slogan ?? null,
          shortDescription: brand?.shortDescription ?? null,
          socialLinks: settings.socialLinks.map(({ platform, url }) => ({ platform, url })),
        },
      },
    };
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
