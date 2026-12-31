# Admin visual consistency

Rules for `admin/src`: spacing, colors, typography, button and modal sizes, localization of error
messages. They complement the [modal UI system blocks](./admin-modal-ui-blocks.md).

## Spacing (`gap`)

- Allowed values: 4, 8, 12, 16, 24 px, which are the Tailwind steps `1`, `2`, `3`, `4` and `6`
  (`gap-2`, `p-4`, `mb-6`). The values 5, 6, 7 and 10 px are not used.
- `Stack` from `zaytra/admin` takes the same values in its `gap` prop.

## Colors

- The theme is the standard shadcn/ui new-york theme with the `neutral` base color, defined as CSS
  variables in `admin/src/app/globals.css` for light and dark mode. Semantic colors come from these
  variables through Tailwind classes: `text-muted-foreground`, `bg-muted`, `border-border`,
  `text-destructive`, `bg-primary`, and the additions `success`, `warning` and `info` (each with a
  `-foreground` pair).
- For icons and text, use `Text tone="success" | "warning" | "danger" | "secondary" | "disabled"` or
  the matching classes instead of `style={{ color: "#…" }}`.
- Tailwind sees only literal class names: never build a class from a template string; map a value to
  a full class name instead.
- Literal colors are allowed only as data, not as styling: brand colors (share buttons, Facebook,
  Google preview), palettes the user picks (segments, option swatches), the
  overlay on top of an image in the media uploader, charts, and code highlighting.
- Red text on a tinted background uses `text-destructive-emphasis`, which keeps its contrast in both
  themes.
- `Badge` is the only status mark. It is a pill, and its color carries the meaning: `success`,
  `warning`, `error`, `info`, or `muted` for a neutral state. The text always names the state.

## Typography

- The base font is Geist at 14 px (`text-sm`). Use `text-xs` (12), `text-sm` (14) and `text-base`
  (16). Literal 10, 11, 13 and values above 16 are allowed only for icons, headings (`Title`, the
  page title of `DataLayout`, the title of a plain `Section`) and decorative elements.

## Button and modal sizes

- Buttons in table cells, toolbars, and compact rows use `size="sm"` (or `icon-sm` for icon-only
  buttons); all others use the default size. `lg` is not used.
- A dangerous button is `variant="destructive"`: red text on a light red background.
- Regular modals use the standard width of 800 px: `ModalFrame` without `size` (size `md`). Forms
  with multiple columns and nested editors also use the standard width. For editors spanning the
  full available width, specify `size="full"`.

## States and wrappers

- A list or section loading error uses `ErrorState`. The only exception is the translation catalog
  load failure screen in `localization/scope-boundary.tsx`: the intl provider may be missing there,
  so it stays on a plain error block with a hardcoded English fallback.
- Page content is split with `Section variant="plain"`, cards are built on the default `Section`; the
  shadcn `Card` is used only for standalone panels such as the auth forms.
- An empty table shows its `empty` text inside the table frame. While the first page loads,
  `DataTable` shows placeholder rows.
- A notice about the whole page is an `Alert` above the content, not a block inside a section.
- Wrapper files of 1-5 lines (`edit-*-identity-modal`) are acceptable: they register a shared block
  under the modal's name, and moving it into the registry directly brings no benefit.

## User-facing messages

- Any text that reaches the screen comes from an intl key. Technical invariant errors
  (`throw new Error("…must be used within…")`, an empty server response inside internal mappers) may
  stay in English as long as they are not shown to the user.
- Apps (`smtp`, `test-twilio`) use `react-intl` from the admin core; their keys live in
  `packages/admin-locales/<locale>/messages/apps.json`.
