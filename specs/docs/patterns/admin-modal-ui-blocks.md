# Admin modal UI system blocks

Rules for `admin/src/layouts/modals/` and `admin/src/ui-kit/`.

## Where blocks live

| Layer                     | Path                                         | What goes there                                               | Examples                                                                   |
| ------------------------- | -------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Modal core                | `admin/src/layouts/modals/`                  | Frame, states, stack hooks, registry                          | `ModalFrame`, `ModalStateAlerts`, `useModalForm`                           |
| Shared domain-free blocks | `admin/src/ui-kit/<block>/`                  | Presentational components without GraphQL or entity knowledge | `Section`, `EmptyState`, `DangerZone`, `ListEditor`, `RhfField`, `FormRow` |
| Domain-aware blocks       | `admin/src/shared/components/<block>/`       | Anything that calls the API or knows an entity's shape        | `PickerField`, `MediaField`, `IdentityFields`, `EntityInfoHeader`          |
| Local                     | `admin/src/domains/<domain>/.../components/` | Only what a single domain needs                               | notification rule editor                                                   |

### Dependency direction

- `ui-kit` does not depend on `shared`, `domains`, or GraphQL.
- `shared` may depend only on the platform domains `@/domains/media`, `@/domains/workspace`, and
  `@/domains/audit` (file upload, project context, change history). Other domains are not imported
  in `shared`.
- Picker configurations for domain entities live in their own domains (`<domain>/pickers/`) and are
  wired up through `registerEntityPickerConfigLoader` in `domains/modals.tsx`;
  `shared/components/entity-picker-modal` knows only the registry and the entity type.

Each block lives in its own folder with an `index.ts`; imports go through `@/ui-kit/<block>` or
`@/shared/components/<block>`, not through internal files.

## Names

- Components and hooks are named by purpose, without `Base`, `Common`, or `Custom` prefixes.
- A modal's name (`name`, testid) always equals its `type` from the registry. In `ModalFrame`,
  `name` is taken from the stack context by default; there is no need to pass it manually.
- Submit labels are chosen from `SubmitKind` (`save`, `create`, `apply`, `done`, `confirm`,
  `delete`; `delete` renders the button as dangerous); arbitrary text is not allowed.

## ModalFrame

`ModalFrame` replaces the `ModalLayout` + `ModalHeader` combination. New modals are written only on
it.

```tsx
<ModalFrame
  title={intl.formatMessage({ id: "admin.system.role.edit.title" })}
  size="md"
  status={query.loading ? "loading" : query.error ? "error" : "ready"}
  onRetry={query.refetch}
  dirty={form.formState.isDirty}
  saving={saving}
  submit={{ kind: "save", onClick: handleSubmit }}
>
  ...
</ModalFrame>
```

- `size`: `sm` 480, `md` 800 (default), `lg` 1100, `full` for full width; `ModalLayout` accepts the
  same value. The `fullWidth` prop has been removed. `bleed` removes body padding (grids, editors).
- `submit`: `null` hides the button (view mode). The button is disabled until `status` is `ready`.
- `status`: `loading`, `error`, `notFound`, `conflict`. The state frame is rendered by
  `ModalStateAlerts`; do not write custom `Skeleton`, `Alert`, and `Empty` for these cases.
- `conflict`: shows a warning and a "Load latest data" button (`onReloadLatest`); if the form is
  dirty, confirmation is requested before reloading.
- `dirty`: the only way to enable close confirmation in a new modal. A manual `setDirty` is allowed
  only inside `useModalForm`.
- `saving`: blocks the close button, ESC, and mask click, and enables loading on submit.
- `headerExtra` instead of a manual `Divider` in the header, `footer` for secondary actions and
  wizard steps.
- `name` for `ModalHeader` is inherited from `ModalLayout`; it is not specified again. The dialog's
  accessible name is set by `ModalLayout` from the header title.
- Custom ESC handlers (`keydown`) are not allowed: the core handles ESC.

## Forms

A modal form is written on `useModalForm` (`@/layouts/modals`), without manual `useForm`,
`setDirty`, `message.*`, and `pop()` after saving.

```tsx
const { form, errors, frameProps } = useModalForm<RoleFormValues>({
  schema: roleSchema,
  defaultValues,
  successMessage: "admin.system.role.edit.saved",
  onSubmit: async (values) => {
    const { role, userErrors } = await updateRole(id, values);
    if (!role && userErrors.length === 0) {
      throw new Error(intl.formatMessage({ id: "admin.core.common.unexpectedError" }));
    }
    return { userErrors };
  },
});

<ModalFrame title={...} {...frameProps}>
  <FormErrorBanner transport={errors.transport} global={errors.global} />
  <FormRow>
    <RhfField control={form.control} name="name" label={...} required>
      {({ field, status }) => <Input {...field} status={status} />}
    </RhfField>
  </FormRow>
</ModalFrame>
```

- `useModalForm` itself synchronizes the stack's dirty state, blocks closing while `onSubmit` runs,
  and after success resets the form, shows the `successMessage` toast, and closes the modal via
  `forcePop`. `submitKind` sets the button label (`create` for creation).
- When saving requires a fresh page context, return `{ redirectTo }` from `onSubmit`. The form
  clears its dirty state and replaces the page without a success toast or stack navigation.
- `useModalForm` options: `values` is external data (entity loading), and the form resyncs without
  losing unsaved input; `successMessage` is a key or `{ id, values }` with ICU parameters;
  `trackDirty: false` is for confirmation forms (typing "DELETE"). `onSave` / `onDelete` /
  `onCreate` callbacks from the payload must return the mutation promise (and `userErrors` if
  needed), otherwise success is shown before the result. Business errors are returned as
  `userErrors`, not thrown; an error without a field goes to the banner, and a transport error goes
  to the banner without a duplicate toast.
- `onSubmit` returns `{ userErrors }`: errors with a field go to `setError`, the rest go to
  `errors.global` (the banner). An exception from `onSubmit` is treated as a transport error
  (`errors.transport`) and is shown as a banner and a toast.
- The mapping of an error path to a form field is set by `fieldMap` (`"details.name": "name"`);
  without it, the full path is used, then trailing segments that match field names. Do not write new
  `map*UserErrorsToFormErrors` helpers or `field.at(-1)` allowlists: the single parser is
  `mapServerErrors` (`ui-kit/server-form/server-errors.ts`).
- `RhfField` (`@/ui-kit/rhf-field`) replaces the Controller + `FieldLabel` + manual error-div
  combination; `admin.*` error keys (including those from zod schemas) are translated automatically.
- `FormErrorBanner` (`@/ui-kit/form-error-banner`) shows transport errors and field-less
  `userErrors` separately. `FormRow` (`@/ui-kit/form-row`) lays out fields in 1, 2, or 3 columns and
  collapses into one on a narrow screen.
- `FormStack` (`@/ui-kit/form-stack`) sets the vertical gap between form elements: 24 px, the same
  for regular fields, groups, hints, and nested `FormRow`. `FormRow` uses the same gap between rows
  and columns. Both containers remove the bottom margin of nested `FormField`
  (`data-slot="form-field"`): the spacing is set only by the container. No manual spacing between
  fields is added inside these containers. Composite elements with their own labels and hints keep
  their internal spacing.
- A form on a page uses `useServerForm` (`@/ui-kit/server-form`), which `useModalForm` is built on.
  It gives `form`, `errors`, `saving`, `submit` and `discard`; `discard` returns the stored values
  and clears the errors.
- A short form, such as a reason or an invitation, opens as a compact dialog: register the modal
  with `presentation: "dialog"` and render `ModalDialog` instead of `ModalFrame`.
- Toasts are shown by `useToast` (`@/ui-kit/toast`): it accepts an intl key or ready-made server
  text. It renders through `sonner`; do not call `toast` from `sonner` directly.

## Stack safety

- Closing a parent while a child has unsaved changes requires confirmation (a separate text in
  intl).
- While a modal (or any modal above it) is saving, the parent and the child are not closed.
- While saving is in progress, the modal stays open: `pop`, ESC, and mask click are ignored. After a
  successful save, the modal is closed via `forcePop`, not via `pop`.
- There is no `confirmOnDirtyClose` flag and no custom confirmation text (`closeConfirmMessage`):
  confirmation is always enabled, and texts come from intl (`admin.core.modal.*`).
- After a modal is removed, focus returns to the element it was opened from (`useRestoreFocus`) if
  focus was lost and remained on `body`. If the opening code has already moved focus (for example, a
  filter picker after confirming a selection), it is not overridden. Modals restored from the URL
  and triggers removed from the DOM do not receive focus. The Radix dialog's built-in focus return
  is disabled (`onCloseAutoFocus` calls `preventDefault`): it would fire after the close animation
  on top of the already-moved focus.

## Registry

- Scopes are set with `MODAL_SCOPE_PRESETS` sets (`layouts/modals/registry/scope-presets.ts`):
  `localization: { scopes: [...MODAL_SCOPE_PRESETS.system] }`. The `core` scope is added by the core
  automatically.
- The payload is typed through `ModalStackPayloads` (extended in the domain's `modals.ts`).
  `createModalStackHook(TYPE)`, `useModalStackItem(TYPE)`, and `useModalStackContext<TYPE>()` infer
  the payload type from `type`.

## Section blocks (stage 3)

- `Section` (`@/ui-kit/section`): a container with a header (`title`, `description`, `icon`,
  `extra`, `actions`), `collapsible`, `tone` (`default`, `warning`, `danger`), `loading`, `flush`
  for a body without padding. Sections are written only on it; `Paper` and `PaperHeader` are kept
  only for the legacy create-project modal; new sections use `Section`.
- `EmptyState` and `ErrorState` (`@/ui-kit/empty-state`): a unified card style with a dashed border
  and background. A list or section loading error uses `ErrorState` with `onRetry`.
- `useConfirm` (`@/ui-kit/confirm`):
  `await confirm({ kind, title, content, okText, confirmText, onConfirm })`. `destructive` renders a
  dangerous button, `typeToConfirm` requires typing `confirmText`. If `onConfirm` throws, `confirm`
  returns `false`, and the caller shows the error. Ad-hoc `AlertDialog` and `Popover` confirmations
  are not allowed in new code.
- `DangerZone` (`@/ui-kit/danger-zone`): `rows` with a button and confirmation via `useConfirm`;
  `confirmDisabled` for rows that open their own modal.
- `InfoNote` is the only action-less hint, and `CheckboxCard` is the only option with a title and
  description.
- `PickerField` (`@/shared/components/picker-field`): an entity selection field on top of
  `EntityPickerModal`. Pickers are opened via `useEntityPicker({ entityType })`; separate picker
  modals are not created for each entity type.
- `ChoiceField` and `ConsequencePanel` (`@/ui-kit/choice-field`): one-of-N selection, `version` is
  `segmented`, `cards`, or `list`; `showConsequence` shows the consequences of the selected option.
- `ListEditor` (`@/ui-kit/list-editor`): dynamic rows on `useFieldArray` with adding, removing,
  ordering arrows, and removal confirmation (`confirmRemove`).

## Standard modal shells (stage 4)

- `EntityDetailModalShell` (`@/layouts/modals`): an entity view modal without submit. `entity`,
  `loading`, `error`, `onRetry`; the frame renders the loading / error / notFound states, and the
  content comes as a function `(entity) => ...`. Custom `Skeleton`, `Alert`, `Empty`, and ESC
  handlers are not allowed.
- `EntitySectionModal` (`@/layouts/modals`): editing a single entity section on `useModalForm`. It
  receives `query`, `schema`, `toFormValues`, `save` (returns `{ saved, userErrors }`), `fieldMap`,
  `successMessage`. A revision conflict (`REVISION_CONFLICT`) switches the frame to `conflict` with
  reloading of the latest data; for this, `useModalForm` accepts the result `{ rejected: true }`.
  Domain wrappers wire up the query and the mutation; the schema, fields, and `buildInput` stay in
  the modal.
- `EntityInfoHeader` (`@/shared/components/entity-info-header`): the entity card header. KPIs come
  only from real data: a metric without a value and without `loading` is hidden; placeholders and
  mock numbers are not allowed.
- `DetailSection` (`@/shared/components/detail-section`): `Section` + `EditAction` for detail card
  sections. Two mutually exclusive modes: `onEdit` (+ `editLabel`, `editDirect`) for a single
  action, or `editItems` for a menu with several items; `editTestId`, `editDisabled`, `editLoading`
  are common.
- `TechnicalMetadata` (`@/shared/components/technical-metadata`): sections for identifiers, source,
  and revisions, raw JSON. `AuditTimeline` from `@/domains/audit` is the only change history
  implementation; in `EntityDetailModalShell` it is passed via the slot
  `audit={(entity) => <AuditTimeline ... />}` and rendered after the content. The `actionError` slot
  shows an action error as a banner above the content, and `footer` accepts a primary action outside
  the header.
- `GridModalBody` (`@/shared/components/grid-modal-body`): a modal body with a grid in `bleed` mode
  and `size="full"`: `toolbar` and `footer` slots, the grid takes the remaining height; the grid
  itself manages the AG Grid theme and scrolling. `!important` to fight frame padding is not
  allowed. `useAgGridTheme` is in `@/shared/hooks/use-ag-grid-theme`.

## Domain blocks (stage 5)

- `IdentityFields` (`@/shared/components/identity-fields`): the "name + handle / code" pair on
  `RhfField` and `useAutoGeneratedFormField`. Schema: `createIdentitySchema(kind)` /
  `createHandleSchema(kind)`, errors `admin.core.identityFields.*`. Auto-generation does not
  overwrite manual input; for an existing entity, pass `initiallyManual`. Writing the pair by hand
  is not allowed. `EntityIdentityModal` is a thin wrapper on `ModalFrame` + `useModalForm`: the
  domain provides `onSubmit → { userErrors }`, `successMessage`, `onSaved`, `fieldMap`.
- `MediaField` (`@/shared/components/media-field`): a single image (avatar, logo). `version` is
  `avatar` or `banner`; `upload(file)` with cropping or `onPick(select)` for external selection.
  Block submit via `onUploadingChange`; throw an upload error as an `Error`, and the field shows a
  toast. Custom Upload + `ImageCropModal` are not allowed. `MediaGallery`
  (`@/shared/components/media-gallery`): a list and grid of an entity's media with upload, ordering,
  featured, and removal.
- `TagsField` (`@/ui-kit/tags-field`): multi-select of tags, groups, segments; when `truncated`, it
  shows a warning and blocks the field. A custom Select + truncation Alert is not allowed.
- `ReorderList` (`@/shared/components/reorder-list`): drag and drop on AG Grid `rowDrag` in
  `ModalFrame size="full" bleed`; `onReorder(move)` returns a promise with `errors`, and ordering is
  optimistic with rollback and a toast. Custom `rowDrag` grids with manual rollback are not allowed.
- `ReasonDialog` (`@/shared/components/reason-dialog`): "reason or comment" (`required`, `presets`,
  `maxLength`, `danger`, `submitKind`, `confirm` by default). Statuses with consequences are chosen
  via `ChoiceField` with a consequences panel; custom status Segmented controls and hardcoded
  consequence texts are not allowed.
- `CollectionManager` (`@/shared/components/collection-manager`): entity rows with an edit / extra /
  remove menu, `renderRow`, `confirmRemove` via `useConfirm`; the modal manages the collection
  state. `ApplyDraftModal` (`@/layouts/modals`): an item draft without a server, payload
  `{ item, onApply, title? }`, submit `apply`, and `toFormValues` and `toItem` when the form differs
  from the item. Domain draft modals are wrappers over it.
- `PreviewTile` (`@/ui-kit/preview-tile`): a "how it will look" preview, the value as text or a
  chip, `empty` and `error` states; HTML email previews are out of scope. KPIs in modals:
  `KPITile size="compact"` in an `auto-fit` grid; do not build ad-hoc statistic blocks.
- `RuleBuilder` (`@/ui-kit/rule-builder`): the only condition tree editor (groups
  `match: all | any`, a "field, operator, value" row). The domain passes a registry
  `fields: IRuleField[]` (type, operators, `createValue`, `renderValue` for complex values) and
  adapts its format to the tree and back. Flat list: `maxGroupLevels={1}`,
  `allowMatchChange={false}`. Operators with multiple values are marked `multiple: true`; labels
  come from `standardRuleOperators(intl)`; validation is `validateRuleTree`; `hidden: true` hides a
  field from the selection but does not lose an existing condition.

## Domain migration results (stages 6-8)

- Create-project was restored from the version before `ModalWizard` was introduced: its own steps
  and navigation, the previous styles, and a `Paper` container on top of `ModalFrame`. The shared
  wizard component was removed.
- All other Admin modals, except third-party app modals (`sdk.ui.ModalLayout`, a public SDK
  contract), are built on `ModalFrame`. `ModalLayout` and `ModalHeader` are internal details of the
  frame and are not used directly.
- `name` and testid equal the registry `type`: `${type}-modal`, `submit-${type}-form-button`,
  `close-${type}-modal-button`. The exception is the `admin-app` SDK wrapper, whose type is dynamic.
- Section modals with a shared query: a domain shell on top of `EntitySectionModal`; an entity with
  several sections is opened through separate section modals, not tabs.
- Row order in forms is set with `ListEditor` arrows; row drag and drop remains only in
  `ReorderList` on AG Grid.
- Rule conditions use only `RuleBuilder`; in a payload, do not compare an operator or code with a
  translated string; compare with a constant.
- `onSave` / `onDelete` / `onCreate` callbacks from the payload return the mutation promise and
  `userErrors`; a "silent success" without a result is not allowed.
- Intl keys are given as literals: template IDs (`${key}`) are not visible to
  `extract-messages.mjs`.
- Mock data in the UI is not allowed: a metric without a data source is not rendered.

## Not allowed in new modals

- A custom `AlertDialog` or confirmation popover: use `useConfirm`.
- Own classes or inline styles for the frame, header, or modal padding.
- A manual error-div instead of `FormField` / `RhfField`.
- Custom `useForm` + `setDirty` + `message.*` instead of `useModalForm`.
- Hardcoded strings: all texts go through intl.
- An ad-hoc empty block instead of `EmptyState` / `ErrorState`.
