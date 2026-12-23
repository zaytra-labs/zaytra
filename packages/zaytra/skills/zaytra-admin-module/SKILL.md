---
name: zaytra-admin-module
description:
  "Build admin UI pages for a Zaytra project service as a Module Federation remote loaded by the
  prebuilt admin shell (zaytra/admin SDK with shadcn/ui components, typed GraphQL documents,
  locales, slots). Use when adding or changing an admin module directory under admin/ in a Zaytra
  project. Only for customer projects, not for the Zaytra framework repository."
---

# Write a Zaytra admin module

The admin shell ships prebuilt inside the `zaytra` package. Your UI is a remote module in
`admin/<module>/` that the shell loads at runtime; you never build or edit the shell. Last verified
on `zaytra@0.1.0-beta.4`. When a detail here disagrees with the installed version, follow
`zaytra-saas-app/references/versioning.md`.

## Scope: customer projects only

These skills are for projects built on Zaytra, never for the Zaytra framework itself. Before any
other step, check where you are:

- **Customer project** (go on): the root `package.json` lists `zaytra` in `dependencies` and the
  project has `zaytra.yml` and `specs/system/`.
- **Framework repository** (stop): the root `package.json` is `@zaytra/services` or has
  `workspaces`, or `packages/zaytra/package.json` exists. Do not apply this skill there; tell the
  user it only applies to customer projects and follow that repository's own `AGENTS.md`.

## Create

```bash
npx zaytra add admin <module> --service <service>   # admin/<module>/ owned by a project service
npx zaytra add admin --app <code>                   # UI of a project App: apps/<code>/admin/
npx -y npm@11 install                               # add writes react, Apollo, react-intl to package.json
```

Layout:

```text
admin/<module>/
  extension.ts                  # defineAdminModule({...}); the only file that makes it a module
  src/page.tsx                  # default export: page component (AdminPageProps)
  src/<feature>/*.tsx           # modals, slot components, forms
  src/graphql/*.graphql         # operations; typed by `zaytra admin codegen`
  __generated__/graphql.ts      # generated, never edit
  locales/en.json               # flat { "id": "ICU message" }
```

## extension.ts

```ts
import { defineAdminModule } from "zaytra/admin";

export default defineAdminModule({
  service: "monitors",
  exposes: {
    "./page": "./src/page.tsx",
    "./monitor-modal": "./src/monitor-modal.tsx",
    "./settings-tab": "./src/settings-tab.tsx",
  },
  extension: {
    displayName: "Monitors",
    page: { module: "./page" },
    navigation: [{ id: "monitors", label: "Monitors", domain: "monitors" }],
    modals: [{ id: "monitor", module: "./monitor-modal" }],
    slots: [
      {
        id: "monitors-settings",
        slot: "project.settings.tabs",
        module: "./settings-tab",
        label: "Monitors",
      },
    ],
  },
});
```

Every `page`, modal and slot `module` must be listed in `exposes`. Slots available:
`project.settings.tabs`, `project.settings.sections` (they receive `orgName`, `projectName`,
`projectId`). Check `ADMIN_SLOTS` in `zaytra/admin` for the current list.

## GraphQL documents

Write operations next to the module and generate types after the supergraph exists:

```graphql
query Monitors {
  monitors(first: 100) {
    totalCount
    edges {
      node {
        id
        name
        url
        status
      }
    }
  }
}
mutation MonitorCreate($input: MonitorCreateInput!) {
  monitorCreate(input: $input) {
    monitor {
      id
    }
    userErrors {
      code
      message
      field
    }
  }
}
```

```bash
npx zaytra codegen && npx zaytra schema build && npx zaytra admin codegen
```

Order matters: service types, then supergraph, then admin documents. Every mutation selects
`userErrors`.

## Page

Use the `@apollo/client/react` hooks with the generated typed documents: the shell provides the
Apollo client (a shared singleton) bound to the selected organization and project, and the hooks
infer data and variable types from the documents.

```tsx
import { useQuery } from "@apollo/client/react";
import { FormattedMessage, useIntl } from "react-intl";
import { Badge, Button, type AdminPageProps } from "zaytra/admin";
import { MonitorsDocument } from "../__generated__/graphql";

export default function MonitorsPage({ sdk }: AdminPageProps) {
  const { Page, DataGrid } = sdk.ui;
  const { data, refetch } = useQuery(MonitorsDocument);
  const intl = useIntl();
  const rows = data?.monitors.edges.map((edge) => edge.node) ?? []; // Relay connection
  type Row = (typeof rows)[number];

  const edit = async (id?: string) => {
    await sdk.modals.open("monitor", id ? { id } : {});
    await refetch();
  };

  return (
    <Page
      title={<FormattedMessage id="monitors.page.title" />}
      actions={
        <Button onClick={() => edit()}>
          <FormattedMessage id="monitors.page.create" />
        </Button>
      }
    >
      <DataGrid<Row>
        rowData={rows}
        getRowId={({ data: row }) => row.id}
        columnDefs={[
          {
            field: "name",
            headerName: intl.formatMessage({ id: "monitors.column.name" }),
            onCellClicked: ({ data: row }: { data?: Row }) => row && edit(row.id),
          },
          { field: "url", headerName: intl.formatMessage({ id: "monitors.column.url" }), flex: 1 },
          {
            field: "status",
            headerName: intl.formatMessage({ id: "monitors.column.status" }),
            cellRenderer: ({ value }: { value: string }) => (
              <Badge variant="outline">
                <FormattedMessage id={`monitors.status.${value}`} />
              </Badge>
            ),
          },
        ]}
      />
    </Page>
  );
}
```

The modal uses `useMutation(MonitorCreateDocument)` for a new monitor. For an edit, load the entity
by global ID and submit changed fields only. Translate column headers and every supported status in
`locales/en.json`. Set `sdk.modals.setCurrentDirty(true)` on edits and clear it after save.

- SDK surface (`AdminPageProps.sdk`): `context` (`orgName`, `projectName`), `modals`
  (`open(id, payload)`, `openCore("media.file.picker", {...})`, `closeCurrent(result)`),
  `navigation` (`openPath`, `openCorePath`), `notifications`, and `ui` (`Page`, `ModalLayout`,
  `LoadingContent`, `DataGrid`). Shared components and hooks from `zaytra/admin`: `useConfirm`,
  `useToast`, `DangerZone`, `EmptyState`, `ErrorState`, `FieldLabel`, `FormRow`, `InfoNote`,
  `Section`, `LocalizedMessage`.
- UI components come from `zaytra/admin`: shadcn/ui (new-york, neutral) primitives such as `Button`,
  `Input`, `Textarea`, `Label`, `Checkbox`, `Switch`, `Badge`, `Alert`, `Card`, `Table`, `Tabs`,
  `Dialog`, `DropdownMenu`, `Popover`, `Tooltip`, `Skeleton`, `Spinner`, typography (`Title`,
  `Text`, `Paragraph`), and shell controls such as `SelectField`, `NumberInput`, `PasswordInput`,
  `DatePicker`, `ActionMenu`, `SegmentedControl` and `Stack`. Icons: `react-icons/lu` (Lucide; add
  `react-icons` to the project dependencies; it is bundled into the module).
- The shell ships one prebuilt Tailwind stylesheet that covers the shell and the SDK components
  only. Utility classes written in a module are not generated: lay out module content with `Stack`
  (`direction`, `gap`, `align`, `justify`, `wrap`) or inline `style`, and use component props
  (`variant`, `size`) for appearance. Colors come from theme CSS variables (`var(--primary)`,
  `var(--muted-foreground)`, `var(--destructive)`, `var(--success)`, `var(--warning)`).
- Import only `zaytra/admin`, `react`, `@apollo/client`, `react-intl`, `react-hook-form`,
  `ag-grid-*` (shared singletons), `react-icons` and your own files. Never import shell internals.
- Forms: `react-hook-form` (installed by `add admin`) with `Input`, `Label` and `FieldLabel`; put
  `userErrors[].field` on fields with `setError`; disable the submit button while a mutation runs
  (`<Button loading={isSubmitting}>`); one modal per create/edit form.

```tsx
const { register, handleSubmit, setError, formState } = useForm<Values>();
const showErrors = (
  errors: ReadonlyArray<{ message: string; field?: ReadonlyArray<string> | null }>,
) => {
  for (const error of errors) {
    const name = error.field?.[0];
    if (name === "name" || name === "url") setError(name, { message: error.message });
    else sdk.notifications.error(error.message);
  }
};
// <Input {...register("name")} aria-invalid={Boolean(formState.errors.name)} />
// {formState.errors.name && <Text tone="danger">{formState.errors.name.message}</Text>}
```

- Edit forms pass the root ID separately and send changed fields under `operations.fields` (for
  example `{ monitorId, operations: { fields: { name } } }`). Close the modal without a call when
  nothing changed.
- Lists: `DataGrid` with server data; show `EmptyState` for an empty project. Column callbacks
  (`valueFormatter`, `cellRenderer`, `onCellClicked`) are not typed from `DataGrid<T>`: annotate
  their parameters (`({ data }: { data?: Row })`, `({ value }: { value: string })`), or
  `zaytra build` fails with TS7031.
- Every visible string goes through `FormattedMessage` with an id in `locales/en.json`
  (`<module>.<area>.<key>`).

## Build and load

```bash
npx zaytra build                 # also type-checks admin/ with the project tsconfig
npx zaytra admin build           # → .zaytra/build/admin/<module>/ and extensions.json
npx zaytra admin dev             # watch mode; requires `npx zaytra dev` (sets ZAYTRA_ADMIN_DEV=1)
```

The `apps` service reads module descriptors once at startup, and every `admin build` writes a new
descriptor hash: restart `npx zaytra dev` after each `admin build`, then reload the page. Without
the restart the page stays on its loading skeleton. There is no HMR.

## Checklist

- [ ] `extension.ts` lists every exposed module; owner service exists.
- [ ] Operations in `src/graphql/*.graphql`, `zaytra admin codegen` ran after `schema build`.
- [ ] List page, create/edit modal, delete confirmed with `useConfirm`, empty state, user errors
      shown.
- [ ] All strings localized in `locales/en.json`.
- [ ] `npx zaytra build` and `npx zaytra admin build` pass; the page loads data in the shell.
