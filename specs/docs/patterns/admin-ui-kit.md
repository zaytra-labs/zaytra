# Admin UI kit

The admin UI is built on shadcn/ui (style `new-york`, base color `neutral`) with Tailwind CSS v4 and
Radix primitives (`radix-ui`). Icons come from `react-icons/lu` (Lucide).

## Where components live

- `admin/src/sdk/ui/shadcn/`: shadcn/ui primitives. They are part of `zaytra/admin`, so the shell
  and remote modules share one instance. Files in the SDK import each other relatively; `@/` and
  `zaytra/admin` imports are forbidden there by the SDK boundary test.
- `admin/src/sdk/ui/controls/`: shell controls on top of the primitives (`ActionMenu`,
  `SelectField`, `NumberInput`, `PasswordInput`, `DatePicker`, `SegmentedControl`, `CountBadge`,
  `Stack`).
- `admin/src/sdk/ui/<block>/`: blocks that the shell and remote modules share: `Section`,
  `DataTable`, `RecordFields`, `DangerZone`, `EmptyState`, `FieldLabel`, `FormRow`, `InfoNote`.
- `admin/src/layouts/shell/`: the frame of both consoles: sidebar, breadcrumbs, refresh button and
  theme menu. Admin and Ops pass their navigation and user menu to it.
- `admin/src/ui-kit/`: shell-only blocks (`FormField`, `ChoiceField`, `Timeline`, `ItemTabs`,
  editors).
- The theme is in `admin/src/app/globals.css`. Brand overrides from `admin.branding.theme` are
  applied as CSS variables by `ui-kit/theme/theme.tsx`.

## Building a page

- A page is a `DataLayout` with a `title` and, when it needs one, a `description`. Extension pages
  get the same header from `sdk.ui.Page`. Do not repeat the page title inside the content.
- Record and settings pages keep the default content width. Pages whose content is one grid or a
  log pass `fullWidth`. Pages do not set their own width.
- Page content is split with `Section variant="plain"`. The bordered `card` variant is for modals,
  forms and standalone blocks.
- Read-only values of a record use `RecordFields`; editing opens a modal from an "Edit" button in
  the section header.
- A list that is loaded whole, or page by page with "Load more", uses `DataTable`. Large lists with
  sorting, filters and selection use `EntityDataGrid` (AG Grid). Both have the same header and row
  look.
- The main action of a page or a section is a labelled button. The `…` menu holds secondary actions
  only, and its button has an accessible name.
- Destructive actions of a record are rows of `DangerZone` at the end of the page. A destructive
  bulk action asks for confirmation with the number of records.

```tsx
<DataLayout title={project.displayName} description={project.handle}>
  <div className="flex flex-col gap-6">
    <Section variant="plain" title={title} actions={<Button variant="outline">{edit}</Button>}>
      <RecordFields items={[{ label: nameLabel, value: project.displayName }]} />
    </Section>
    <Section variant="plain" title={membersTitle}>
      <DataTable
        label={membersTitle}
        rows={members}
        rowKey={(member) => member.id}
        onRowClick={openMember}
        columns={[{ key: "name", label: nameLabel, render: (member) => member.name }]}
        empty={noMembers}
      />
    </Section>
  </div>
</DataLayout>
```

A row of `DataTable` with `onRowClick` opens by click and by Enter. Buttons, links and menus inside
the cells keep their own clicks.

## Styling rules

- Use Tailwind classes with theme variables (`bg-muted`, `text-muted-foreground`, `border-border`).
  Class names must be literal strings: Tailwind does not see names built at runtime.
- Merge class names with `cn` from `zaytra/admin`.
- Remote modules are not scanned by the shell's Tailwind build: they lay out content with `Stack` or
  inline styles and style components through their props.
- Overlay layers: dialogs `z-[1000]`, alert dialogs `z-[1010]`, popovers and menus `z-[1050]`,
  tooltips `z-[1100]`.

## Test IDs for menu items

When adding test IDs to `ActionMenu` items, set `data-testid` directly on the item object.

Use this pattern:

```tsx
const items = options.map(({ label, value }) => ({
  key: value,
  label,
  "data-testid": `menu-item-${value}`,
  onClick: () => onChange(value),
}));
```

Do not use this pattern:

```tsx
const items = [
  {
    key: "delete",
    label: <span data-testid="delete-menu-item">Delete</span>,
  },
];
```
