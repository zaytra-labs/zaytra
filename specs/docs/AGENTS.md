# Zaytra shared project documentation

The `specs/docs/` directory holds architecture decisions, implementation rules, configuration and
the documentation of shared Zaytra packages.

## How to use

- Use `rg --files specs/docs` to list the documents.
- Use `rg` to search for exact text, terms and wiki links.
- Read the documents relevant to the task before planning or changing code.
- For architectural tasks, start with `architecture/`, `adrs/`, `patterns/` and `configuration/`.

## When to read

Always study the documents relevant to the task when:

- writing an implementation plan;
- changing the architecture, module structure, GraphQL layer, generated types or configuration;
- changing shared patterns and reusable packages;
- answering questions about conventions, architecture decisions and documented project behaviour.

## Search strategy

Use exact search through `rg` when:

- you need to find every mention of a specific term;
- the request contains a file, package, service or API name;
- you need to check wiki links or headings.

List files and read selected documents when:

- the task concerns architecture or conventions;
- a broad area is mentioned: GraphQL, repositories, resolvers, federation, codegen or configuration;
- the path to the relevant document is already known.

## Distribution to customer projects

- These rules are the same in every Zaytra project. In a customer project `specs/docs/` holds the
  product architecture, ADRs and patterns, and the public platform documentation is in
  `specs/system/docs/`, read-only.
- A document of the platform is delivered to customer projects only when its frontmatter has
  `distribution: public`. Set it on architecture, configuration, pattern and ADR documents that
  describe public contracts: exports, project structure, extension mechanisms and public events.
  Plans, internal ADRs and documents about the internals of platform services stay without it.
- A public document must not link to a document that is not public.

## Structure

- `architecture/`: the architecture of the current system;
- `adrs/`: architecture decisions and documents about target changes;
- `configuration/`: build, codegen, federation, Drizzle and bootstrap;
- `patterns/`: shared implementation patterns;
- `packages/`: documentation of reusable packages;
- `inventory/`: reviews of service business-logic coverage.

## Language

- All documents are written in English. Cyrillic and other non-English text are not allowed.
- Machine identifiers, API names, error codes, paths and library names are kept as they are.

## Editing rules

- Keep shared documentation in Markdown.
- Put reusable rules and patterns in `patterns/`.
- Put architecture decisions and documents about target changes in `adrs/`, and overviews of the
  current system in `architecture/`.
- Put package documentation in `packages/<package>/`.
- Do not mix documentation with canonical specs or implementation plans.
- Do not edit generated/index directories if they appear.
- All wiki links from this layer must start with `specs/docs/`. In a customer project a link to the
  platform documentation starts with `specs/system/docs/`.
