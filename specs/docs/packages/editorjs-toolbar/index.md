# @zaytra/editorjs-toolbar

A headless controller for a fixed formatting toolbar for Editor.js, plus a thin React adapter. The
package contains no UI: the consumer provides the markup, icons, labels, and theme. The Admin editor
uses it in `admin/src/ui-kit/editor`.

## Contents

- `@zaytra/editorjs-toolbar` — `createToolbarController` and command factories. Depends only on the
  `@editorjs/editorjs` types and the DOM.
- `@zaytra/editorjs-toolbar/react` — `useToolbarController` creates a controller for the lifetime of
  an editor instance; `useToolbarState` subscribes a component via `useSyncExternalStore`.

## Controller

`createToolbarController({ editor, holder, commands, onMutation })` is called after
`editor.isReady`. The controller:

- tracks `selectionchange` and keeps a copy of the last range inside `holder`;
- resolves the block via `blocks.getBlockByElement` and reads its data via `BlockAPI.save()`, not
  via plugin CSS classes;
- caches block data until the editor DOM changes; a `MutationObserver` watches `childList` and
  `characterData`, but not the attributes that Editor.js changes on hover and focus;
- publishes an immutable `ToolbarState` snapshot and notifies subscribers only when it changes;
- runs at most one command at a time, restores the selection before running, and reports errors via
  `state.error`.

The selection and block data are published together: until `save()` of the new block completes,
commands work with the previous consistent pair.

`onMutation` receives the command's Promise synchronously, before the DOM changes. The Promise
always resolves successfully, so the host can queue a document save after the command (see
`syncChange` in `editor-core.tsx`).

### Holding the selection

Focus in a toolbar button or in a popup removes the document selection from the editor.

- `addSurface(element)` — focus inside the element (usually the toolbar root) keeps the last range.
- `hold()` — holds the range while a popup outside the toolbar is open: a menu or a link form.
  Returns a release function.

`run()` captures the context synchronously. Therefore a popup first invokes the command and only
then releases `hold`.

## Commands

A command is an object `{ id, isEnabled, isActive?, value?, run }`. The list is passed to the
controller once; running is done through the object itself: `controller.run(command, argument)`, so
the argument type is checked by the compiler.

| Factory              | Purpose                                                                       |
| -------------------- | ----------------------------------------------------------------------------- |
| `inlineCommand`      | `document.execCommand` on the selection; `stateful: false` for `removeFormat` |
| `linkCommand`        | create, replace, or remove a link; `value` is the href under the cursor       |
| `blockTypeCommand`   | conversion to a tool or variant (`{ level }`, `{ style }`)                    |
| `blockFieldCommand`  | value of a block data field, for example `align`                              |
| `insertBlockCommand` | inserts a block after the current one, optionally with a block for the cursor |

`blockTypeCommand` saves the block again before converting. `blocks.convert()` in Editor.js 2.31
cleans the exported string with the target tool's sanitize config used as a tag map and loses inline
markup. The `transfer` option returns the target block content explicitly; in Admin it carries over
the inline HTML of paragraphs, headings, and list items.

## Limitations

- Inline commands use `execCommand`, and the browser chooses the tag: Chromium creates `b`, `i`,
  `u`, `strike`. The `@zaytra/rich-text` contract normalizes them to `strong`, `em`, `u`, `s`.
- `queryCommandState` takes the computed style into account, so bold appears active in headings and
  underline appears active in links.
- Arrow-key navigation within the toolbar (roving tabindex) is not implemented.

## Tests

```bash
yarn workspace @zaytra/editorjs-toolbar test
```

Unit tests use jsdom and a fake Editor.js API.
