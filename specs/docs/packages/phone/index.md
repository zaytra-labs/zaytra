---
tags:
  - package
  - validation
---

# Phone

The `@zaytra/phone` package (subpath `zaytra/phone`) validates phone numbers consistently across all
services and Apps. The platform stores and accepts phone numbers only in E.164.

## API

- `E164_PATTERN` — syntactic check: `+`, first digit 1–9, 7 to 15 digits in total. Suitable for zod
  schemas and checks without a numbering plan reference.
- `parseE164Phone(value)` — accepts only a number already in E.164 (surrounding whitespace is
  trimmed) and validates it against the country numbering plan via `libphonenumber-js/max`. Returns
  `{ e164, country }` or `null`. `country` is ISO 3166-1 alpha-2 if the numbering plan unambiguously
  identifies the country.

The package does not parse national formats (`067 123 45 67`, numbers with spaces): the client
builds the E.164 number from the country and user input before calling the API.

## Where it is used

- `services/project`: `phoneNumbers` in `projectUpdate` are validated with `E164_PATTERN`.
