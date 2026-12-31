# Zaytra shared documentation

This layer contains architecture decisions, shared implementation rules, configuration and
documentation for reusable packages. It provides context for the actual normative specifications in
`specs/canonical/`.

## Sections

- [[specs/docs/architecture/service-structure|Architecture]]
- [[specs/docs/architecture/executable-specifications|How executable specifications work]]
- [[specs/docs/architecture/tenant-lifecycle|Tenant lifecycle]]
- [[specs/docs/architecture/limits-and-billing|Limits and customer billing]]
- [[specs/docs/adrs/decisions|Architecture decisions]]
- [[specs/docs/configuration/bootstrap-config|Configuration]]
- [[specs/docs/patterns/script|Implementation patterns]]
- [[specs/docs/patterns/e2e-tests|E2E test requirements]]
- [[specs/docs/packages/service-runtime/index|Shared Kernel]]
- [[specs/docs/packages/workflow-runtime/index|DBOS]]
- [[specs/docs/packages/drizzle-query/index|Drizzle Query]]
- [[specs/docs/packages/graphql-resolver/index|Type Resolver]]
- [[specs/docs/architecture/app-manifest|Apps: boundaries and manifest fields]]
- [[specs/docs/adrs/framework-distribution|Delivering the framework to customers]]
- [[specs/docs/adrs/iam-authentication-storage|IAM authentication storage and platform initialization]]
- [[specs/docs/adrs/iam-headless-application-auth|IAM: headless authentication of application users]]
- [[specs/docs/packages/auth/index|Authentication components and route handler]]
- [[specs/docs/packages/admin-sdk/admin-modules-cli|Project admin modules: build, dev, codegen]]
- [[specs/docs/inventory/audit-business-logic-readiness-review|Audit business logic coverage review]]

## Purpose

- Canonical specs describe mandatory observable behaviour.
- Shared documentation explains architecture, conventions and implementation approaches.
- ADRs record the reasons behind architecture decisions.
- Specs may link to shared documentation, but documentation does not override normative
  requirements.
