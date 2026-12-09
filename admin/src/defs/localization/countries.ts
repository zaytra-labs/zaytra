import { CountryCode } from "./country-code";

const countryNames = new Intl.DisplayNames(["en"], { type: "region" });

export const allowedCountries = Object.values(CountryCode);

export const shopCountries = allowedCountries.map((value) => ({
  value,
  name: countryNames.of(value) ?? value,
}));
