# Admin modal stack URL projection

Observable behavior: `specs/canonical/shared/admin-modal-url-projection.md`.

Participation is chosen when an instance is opened; the default is `url: false`:

```ts
const { push } = useModalStack();
push("document", { entityId: documentId }, { url: true });
push("document", { entityId: documentId });

const { push: openDocument } = useDocumentModal();
openDocument({ entityId: documentId }, { url: true });
```

The third argument of a plain `push` and the second argument of a typed hook accept
`IModalStackOpenOptions`: `url`, `owner`, `onRemoved`.

In the registry, a type describes how it is restored. Example for a self-loading card:

```ts
const url = createModalUrlCodec({
  schema: z.object({ id: z.string().min(1) }),
  project: (payload) => ({ id: String(payload.entityId ?? "") }),
  restore: ({ id }) => ({ entityId: id }),
});

registerModalStackItem({ type: "example", component: ExampleModal, url });
```

`schema` validates parameters in both directions. `project` selects only JSON data, and `restore`
synchronously returns the payload for the regular component. Entity loading and mutations stay in
the domain. Personal data, secrets, or draft content should not be put in the URL.

A form or picker can have a codec too. It must be able to wire up its action from the persisted
context, without a mandatory callback from the skipped parent. `url: true` by itself does not make a
callback or a draft restorable.

The projection is serialized with `qs` using `encodeValuesOnly: true`, like the `usePageConfig`
parameters: `modals[0][type]=document&modals[0][id]=…`. Open parameters sit next to `type`, without
a `params` wrapper. Document, folder, and collection cards persist only `id`; the `view` mode is not
written. The `type` key is reserved by the core. An array of objects uses indexes to preserve order
and repeated openings of the same type. On read, `qs` returns string values; codecs with numbers or
booleans must convert them explicitly with their schema. Limits: 32 instances, 16000 characters of
serialized projection. Parameter keys are normalized for stable comparison. An unknown or invalid
chain is rejected as a whole.

The controller is mounted inside `ModalStack`, waits for `modalStackRegistry.markReady()` after the
built-in types are registered, and synchronizes state through `history.replaceState`, preserving the
Next state and the other parts of the URL. No separate browser history entries are created for
modals. External changes to query parameters and `popstate` are re-read; the matching part of the
stack keeps its component instances. Changes to `dirty`, `saving`, and transient modals do not
rewrite the URL.

Protecting unsaved forms when the page itself changes belongs to the application's general
navigation. The controller protects projection changes within a single path; after a completed path
change, the old stack is cleared so it is not carried into another context.

A domain modal's codec is registered in `admin/src/domains/modals.tsx`. The projection is explicitly
enabled in the row-open handlers of their main lists. All other opening sites keep `url: false`
until the calling code explicitly opts into the projection.

The `translations` modal is included in the URL when opened from an entity card and from the
translations hub. Its codec persists the required parameters `owner`, `resourceType`, the optional
`resourceId`, and the passed `locales` set. Missing parameters are not written. On reload, the
original opening context is restored; unsaved translations do not end up in the URL.

## Copying an Admin link

An `EntityInfoHeader.quickActions` action with `kind: "copy-admin-url"` uses the shared
`useCopyAdminUrl`. No local `onSelect` is set for such an action. The label, icon, and position of
the button stay with the calling component.

In a modal, the handler takes the first runtime element of the stack at the moment of the click and
builds the link through the same codec and `qs`, regardless of its `url`. All other levels are
excluded. The open stack, dirty flags, and the address bar do not change. Outside a modal context,
the page link is copied without the modal projection. A card with this action needs a registered
codec; domain Copy admin URL handlers should not simply copy `window.location.href`.
