import { gql } from "@apollo/client";

export const GENERAL_SETTINGS_PROJECT_FRAGMENT = gql`
  fragment GeneralSettingsProjectFields on Project {
    id
    name
    displayName
    status
    email
    defaultLocale
    languageSettings {
      code
      name
      isActive
    }
    contactDetails {
      name
      slug
      email
      phoneNumbers
    }
    address {
      companyName
      countryCode
      addressLine1
      addressLine2
      city
      administrativeArea
      postalCode
    }
    brand {
      defaultLogo {
        id
        url
      }
      squareLogo {
        id
        url
      }
      coverImage {
        id
        url
      }
      primaryColor
      secondaryColor
      slogan
      shortDescription
      socialLinks {
        platform
        url
      }
    }
    defaults {
      timezone
    }
  }
`;
