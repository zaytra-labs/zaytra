---
tags:
  - architecture
  - configuration
related:
  - specs/docs/configuration/bootstrap-config
  - specs/docs/configuration/build-config
---

# Configuration architecture

Service configuration is stored in YAML, supports environment variable substitution, and is loaded
by the initialization layer. Individual service settings must not duplicate shared defaults without
need.

## Sections

- [[specs/docs/configuration/bootstrap-config|Bootstrap configuration]]
- [[specs/docs/configuration/build-config|Build configuration]]
- [[specs/docs/configuration/codegen-config|Codegen configuration]]
- [[specs/docs/configuration/drizzle-config|Drizzle configuration]]
- [[specs/docs/configuration/federation-config|Federation configuration]]
- [[specs/docs/configuration/service-runtime-routing|Service placement and runtime routing]]

## Rules

- Secrets come from the environment or a secret store and are not committed to the repository.
- Configuration is validated before the service starts.
- A missing required setting causes an explicit error and aborts initialization.
- Development defaults do not define the production topology or data boundaries.
