# Admin visual consistency

Rules for `admin/src`: spacing, colors, typography, button and modal sizes, localization of error
messages. They complement the [modal UI system blocks](./admin-modal-ui-blocks.md).

## Spacing (`gap`)

- Allowed numeric values: 4, 8, 12, 16, 24. The values 5, 6, 7, and 10 are not used.
- Named `Flex`/`Space` sizes (`small` = 8, `middle` = 16, `large` = 24) are allowed and fit the
  scale; there is no need to mix numeric and named notation in one file for the same spacing.
- Recurring spacing in `createStyles` comes from tokens (`token.marginXS`, `token.marginSM`,
  `token.margin`).

## Colors

- Semantic colors (success, warning, error, secondary text, borders, shadows) come from antd tokens:
  `colorSuccess`, `colorWarning`, `colorError`, `colorInfo`, `colorBorder`, `colorBorderSecondary`,
  `colorFillTertiary`, `boxShadowSecondary`, `boxShadowTertiary`.
- For icons and text outside styles, use
  `Typography.Text type="success" | "warning" | "danger" | "secondary"` (or `disabled`) instead of
  `style={{ color: "#…" }}`.
- Literal colors are allowed only as data, not as styling: brand colors (share buttons, Facebook,
  Google preview), the AI button gradient, palettes the user picks (segments, option swatches), the
  overlay on top of an image in the media uploader, charts, and code highlighting.

## Typography

- In `createStyles`, font size is set with tokens: `token.fontSizeSM` (12), `token.fontSize` (14),
  `token.fontSizeLG` (16). Literal 10, 11, 13 and values above 16 are allowed only for icons and
  decorative elements.

## Button and modal sizes

- Buttons in table cells, toolbars, and compact rows use `size="small"`; all others use the default
  size. `large` is not used.
- Regular modals use the standard width of 800 px: `ModalFrame` without `size` (size `md`). Forms
  with multiple columns and nested editors also use the standard width. For editors spanning the
  full available width, specify `size="full"`.

## States and wrappers

- A list or section loading error uses `ErrorState`. The only exception is the translation catalog
  load failure screen in `localization/scope-boundary.tsx`: the intl provider may be missing there,
  so it stays on `Result` with a hardcoded English fallback.
- antd `Card` remains only in the section navigator and the filter widget; all other cards are built
  on `Section`.
- Wrapper files of 1-5 lines (`edit-*-identity-modal`) are acceptable: they register a shared block
  under the modal's name, and moving it into the registry directly brings no benefit.

## User-facing messages

- Any text that reaches the screen comes from an intl key. Technical invariant errors
  (`throw new Error("…must be used within…")`, an empty server response inside internal mappers) may
  stay in English as long as they are not shown to the user.
- Apps (`smtp`, `test-twilio`) use `react-intl` from the admin core; their keys live in
  `packages/admin-locales/<locale>/messages/apps.json`.
