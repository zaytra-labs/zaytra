import type { CountryCode } from "@/defs/localization";
import type { LocaleCode } from "@/graphql/types";

export enum CreateProjectSteps {
  Information = 0,
  Localization = 1,
  Finish = 2,
}

export interface ICreateProjectFormValues {
  name: string;
  country: CountryCode | null;
  locales: LocaleCode[];
}
