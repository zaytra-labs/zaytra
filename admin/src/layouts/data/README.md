# DataLayout

Layout of every console page: lists, records and settings.

## Features

- **Slot-based architecture** - every section can be replaced
- **Quick props** - simple cases with minimal code
- **Compound components** - full control when needed
- **Sticky toolbar/footer** - configurable sticky behavior
- **Loading state** - built-in loading indicator

## Structure

```
┌─────────────────────────────────────────────────────────┐
│  HEADER                                                 │
│  [Title + Badge]                  [Extra] [...] [New]  │
│  [Description]                                          │
├─────────────────────────────────────────────────────────┤
│  TOOLBAR (sticky)                                       │
│  [Left slot]              [Center slot]    [Right slot] │
├─────────────────────────────────────────────────────────┤
│  CONTENT                                                │
│  [children]                                             │
│                                                         │
├─────────────────────────────────────────────────────────┤
│  FOOTER (sticky)                                        │
│  [Left slot]                               [Right slot] │
└─────────────────────────────────────────────────────────┘
```

## Usage

### Minimal

```tsx
import { DataLayout } from "@/layouts/data";

<DataLayout title="Roles">
  <RoleTable />
</DataLayout>;
```

### With Quick Props

```tsx
<DataLayout
  title="Roles"
  count={150}
  extra={<CustomHeaderControl />}
  actions={[
    { key: "import", label: "Import", onClick: handleImport },
    { key: "export", label: "Export", onClick: handleExport },
  ]}
  onCreate={handleCreate}
  toolbar={<FilterWidget {...filterProps} />}
  footer={<Pagination {...paginationProps} />}
>
  <RoleTable data={roles} />
</DataLayout>
```

### With Toolbar Slots

```tsx
<DataLayout
  title="Roles"
  count={150}
  onCreate={handleCreate}
  footer={<Pagination {...paginationProps} />}
>
  <DataLayout.Toolbar left={<FilterWidget />} right={<SearchInput />} />
  <RoleTable data={roles} />
</DataLayout>
```

### Full Compound Components

```tsx
<DataLayout>
  <DataLayout.Header>
    <Breadcrumb items={breadcrumbs} />
    <DataLayout.HeaderActions>
      <Button>Export</Button>
      <Button>Import</Button>
    </DataLayout.HeaderActions>
  </DataLayout.Header>

  <DataLayout.Toolbar sticky>
    <DataLayout.ToolbarLeft>
      {selectedRows.length > 0 && <BulkActions rows={selectedRows} />}
      <FilterWidget {...filterProps} />
    </DataLayout.ToolbarLeft>
    <DataLayout.ToolbarRight>
      <SearchInput value={search} onChange={setSearch} />
      <ColumnSelector />
    </DataLayout.ToolbarRight>
  </DataLayout.Toolbar>

  <RoleTable data={roles} />

  <DataLayout.Footer left={<Pagination />} right={<RowsPerPage />} />
</DataLayout>
```

### Custom Header

```tsx
<DataLayout toolbar={<Toolbar />} footer={<Pagination />}>
  <DataLayout.Header>
    <div className="flex items-center justify-between">
      <div className="flex flex-col">
        <Title level={4}>Roles</Title>
        <Text tone="secondary">Manage access roles</Text>
      </div>
      <Button variant="outline">
        <LuDownload />
        Export
      </Button>
    </div>
  </DataLayout.Header>

  <RoleTable />
</DataLayout>
```

### Loading State

```tsx
<DataLayout title="Roles" loading={isLoading}>
  <RoleTable data={roles} />
</DataLayout>
```

### Page Width

The content of a page has one maximum width. A page whose content is a grid or a log takes the whole
screen with `fullWidth`; pages do not set a width of their own.

```tsx
<DataLayout title="Files" description="Images and documents of the project" fullWidth>
  <FilesGrid />
</DataLayout>
```

### Standard actions

Pass a callback via `onCreate` to show the standard `New` button. The `actions` array is shown in a
dropdown menu under the `…` button placed before `New`. For arbitrary components in the header, use
the `extra` slot; it is shown before the standard buttons.

## API

### DataLayout Props

| Prop            | Type                 | Default      | Description                                     |
| --------------- | -------------------- | ------------ | ----------------------------------------------- |
| `children`      | `ReactNode`          | **required** | Content (table, cards, etc.)                    |
| `title`         | `ReactNode`          | -            | Page title                                      |
| `description`   | `ReactNode`          | -            | Explanation of the page under the title         |
| `count`         | `number`             | -            | Badge count next to title                       |
| `actions`       | `DataLayoutAction[]` | -            | Items of the standard actions dropdown menu     |
| `extra`         | `ReactNode`          | -            | Arbitrary components on the right of the header |
| `onBack`        | `() => void`         | -            | Shows the back button before the title          |
| `onCreate`      | `() => void \| null` | -            | Shows the standard `New` button                 |
| `toolbar`       | `ReactNode`          | -            | Toolbar content                                 |
| `footer`        | `ReactNode`          | -            | Footer content                                  |
| `loading`       | `boolean`            | `false`      | Show loading state                              |
| `stickyToolbar` | `boolean`            | `true`       | Make toolbar sticky                             |
| `stickyFooter`  | `boolean`            | `true`       | Make footer sticky                              |
| `fullWidth`     | `boolean`            | `false`      | Content takes the whole width of the screen     |
| `name`          | `string`             | -            | Test ID prefix                                  |
| `className`     | `string`             | -            | Additional CSS class                            |

### Compound Components

#### `<DataLayout.Header>`

Custom header section.

```tsx
<DataLayout.Header className="my-header">{/* any content */}</DataLayout.Header>
```

#### `<DataLayout.Title>`

Title with optional badge.

```tsx
<DataLayout.Title count={150}>Roles</DataLayout.Title>
```

| Prop       | Type        | Description |
| ---------- | ----------- | ----------- |
| `children` | `ReactNode` | Title text  |
| `count`    | `number`    | Badge count |

#### `<DataLayout.HeaderActions>`

Container for header action buttons.

```tsx
<DataLayout.HeaderActions>
  <Button>Export</Button>
  <Button variant="outline">Import</Button>
</DataLayout.HeaderActions>
```

#### `<DataLayout.Toolbar>`

Toolbar section with optional slots.

```tsx
// With children
<DataLayout.Toolbar sticky>
  <MyToolbarContent />
</DataLayout.Toolbar>

// With slots
<DataLayout.Toolbar
  left={<Filters />}
  center={<Tabs />}
  right={<Search />}
  sticky
/>
```

| Prop       | Type        | Default | Description         |
| ---------- | ----------- | ------- | ------------------- |
| `children` | `ReactNode` | -       | Full custom content |
| `left`     | `ReactNode` | -       | Left slot           |
| `center`   | `ReactNode` | -       | Center slot         |
| `right`    | `ReactNode` | -       | Right slot          |
| `sticky`   | `boolean`   | `true`  | Sticky position     |

#### `<DataLayout.Toolbar.Left>`, `<DataLayout.Toolbar.Center>`, `<DataLayout.Toolbar.Right>`

Slot components for toolbar composition.

```tsx
<DataLayout.Toolbar>
  <DataLayout.ToolbarLeft>
    <Filters />
  </DataLayout.ToolbarLeft>
  <DataLayout.ToolbarRight>
    <Search />
  </DataLayout.ToolbarRight>
</DataLayout.Toolbar>
```

#### `<DataLayout.Content>`

Content wrapper (automatically wraps children).

#### `<DataLayout.Footer>`

Footer section with optional slots.

```tsx
// With children
<DataLayout.Footer sticky>
  <MyFooterContent />
</DataLayout.Footer>

// With slots
<DataLayout.Footer left={<Pagination />} right={<RowsPerPage />} />
```

| Prop       | Type        | Default | Description         |
| ---------- | ----------- | ------- | ------------------- |
| `children` | `ReactNode` | -       | Full custom content |
| `left`     | `ReactNode` | -       | Left slot           |
| `right`    | `ReactNode` | -       | Right slot          |
| `sticky`   | `boolean`   | `true`  | Sticky position     |

## Hooks

### `useDataLayoutContext()`

Access layout context inside children.

```tsx
const { loading } = useDataLayoutContext();
```

## Examples

### Roles Page

```tsx
"use client";

import { useState } from "react";
import { DataLayout } from "@/layouts/data";
import { FilterWidget, useFilters } from "@/layouts/filters";
import { useModalStack } from "@/layouts/modals";

export default function RolesPage() {
  const [search, setSearch] = useState("");
  const { filters, widgetProps } = useFilters({ schema: filterSchema });
  const { push } = useModalStack();

  return (
    <DataLayout
      title="Roles"
      count={roles.length}
      onCreate={handleCreate}
      actions={[
        { key: "import", label: "Import", onClick: handleImport },
        { key: "export", label: "Export", onClick: handleExport },
      ]}
    >
      <DataLayout.Toolbar
        left={
          <FilterWidget
            {...widgetProps}
            searchProps={{
              searchValue: search,
              onChangeSearchValue: setSearch,
            }}
          />
        }
      />

      <RoleTable data={roles} onRowClick={(row) => push("workspace-role", { entityId: row.id })} />

      <DataLayout.Footer left={<Pagination page={1} total={100} />} />
    </DataLayout>
  );
}
```

### Members Page with Bulk Actions

```tsx
"use client";

import { useState } from "react";
import { DataLayout } from "@/layouts/data";
import { BulkActions } from "@/components/BulkActions";

export default function MembersPage() {
  const [selectedRows, setSelectedRows] = useState([]);

  return (
    <DataLayout title="Members" count={members.length}>
      <DataLayout.Toolbar
        left={
          <>
            {selectedRows.length > 0 && (
              <BulkActions
                count={selectedRows.length}
                onDelete={() => handleDelete(selectedRows)}
                onArchive={() => handleArchive(selectedRows)}
              />
            )}
            <FilterWidget {...filterProps} />
          </>
        }
        right={<SearchInput />}
      />

      <MembersTable
        data={members}
        selectedRows={selectedRows}
        onSelectionChange={setSelectedRows}
      />

      <DataLayout.Footer left={<Pagination />} />
    </DataLayout>
  );
}
```
