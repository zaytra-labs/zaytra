---
id: "rct1"
type: shared
title: Consistent representation of rich text
status: draft
owners:
  - admin
---

## Requirements

### BR-rtx1 — The document defines all text representations

Rich text must have a validated Editor.js document and HTML and plain text derived from it.
Paragraphs, headings of levels 1–4, ordered and unordered lists, and delimiters are supported. Links
and inline markup must be validated by a single contract shared by the server and the editor.
Clearing the field is expressed by a domain null. Inconsistent representations and unknown blocks
must not be saved as a valid document.

#### SC-rtx1 — Reopening and saving

A document with a heading, a paragraph, a list, and a link is imported and opened in the editor.
Saving without changes yields consistent representations with the same meaning of text and links.

### BR-rtx2 — HTML conversion excludes active content

HTML parsing must not execute code or load external resources. Scripts, active elements, event
handlers, and dangerous link schemes must be removed with safe diagnostics. Allowed inline elements
are strong/b, em/i, u, s/strike, code, a, br; links use http, https, mailto, tel, or a relative path
within the site. The only attributes carried over are a validated link href, the start number of an
ordered list, and an allowed alignment of a supported block. Arbitrary CSS properties and values
must not be saved. Accepting losses does not disable sanitization.

#### SC-rtx2 — Active content and a hidden link scheme

The HTML contains a script, an onerror handler, and a link with encoded javascript. The conversion
does not execute the content, the resulting document contains no active elements or dangerous link,
and the diagnostics do not disclose the executable source HTML.

### BR-rtx3 — Content loss requires an explicit decision

A safe unsupported structure must be converted to accessible text with a warning. Tables, images,
and embedded objects must not be silently declared supported blocks. A field that cannot be
represented meaningfully is blocked. The preview must use the already sanitized result and require
acceptance of the losses or exclusion of the group.

#### SC-rtx3 — A table and an image in the text

The text contains a table with text and an image. The table text is kept in an accessible form, and
the loss of structure and of the image is reflected in the diagnostics. Until acceptance, the group
is not allowed to be written.

### BR-rtx4 — Size and complexity are limited

Conversion and validation must limit the size of the source text, the number of nodes, the depth,
the number of blocks, and the size of inline content. Exceeding a limit rejects the whole field
without a partial result. The contract version is saved together with the preview and does not
change an already prepared document.

#### SC-rtx4 — Excessive nesting

The HTML or the document contains nesting beyond the configured limit. The conversion fails with a
limit error and does not return truncated text as successfully processed.

### BR-rt05 — The canonical write revalidates the document

When a rich text field is created or modified, the owning service must revalidate the JSON with the
shared contract and derive the stored HTML and text from it. Arbitrary HTML and text from the client
are not a source of content. The change audit must contain the sanitized representation that was
actually saved. An unsupported document is rejected as a whole.

#### SC-rt05 — The client sent contradictory representations

The client sent a supported paragraph JSON, a different plain text, and HTML with a script. The
service saves the validated paragraph and the representations derived from it; the script and the
substituted text are absent from the record and the audit. Repeating the same JSON does not create a
field change.

### BR-rtx6 — Alignment is saved together with the block

Paragraphs, headings, and lists must support left, center, right, and justified alignment. The
selected alignment must be saved in the document and reproduced in HTML and in the editor after
reopening. Left alignment is the default; it does not require a separate value in the canonical
document. Plain text does not depend on alignment. Conversion between supported block types must
preserve alignment. An invalid alignment value in the document is rejected. HTML import carries over
only an allowed text-align property of a supported block; other CSS declarations are removed with
diagnostics.

#### SC-rtx6 — Saving and reopening aligned text

An administrator selects center alignment for a paragraph, right alignment for a heading, and
justified alignment for a list. After saving and reopening, each block is displayed with the
selected alignment. The resulting HTML, once imported, yields the same document and plain text.

#### SC-rtx7 — Validation of allowed alignment values

A document with an invalid alignment value is rejected as a whole. HTML with an allowed text-align
and an extraneous CSS declaration keeps only the alignment and returns diagnostics about the removed
attributes. Arbitrary CSS does not reach the result.

### BR-rtx8 — Format selection buttons combine a toggle and a menu

In the editor toolbar, the heading, list, and alignment buttons must consist of a toggle and a
separate menu button. The menu applies the selected option and displays it on the toggle. Undoing a
heading or a list returns the block to a paragraph; undoing alignment returns left alignment. After
undoing, the toggle action reverts to H1 for the heading, a bulleted list for the list, and center
alignment for alignment. The heading menu contains H1, H2, and H3, and the paragraph is placed last
after a separator. An H1 heading is saved and imported by the shared rich text contract.

#### SC-rtx8 — Selecting an option and undoing a list

An administrator selects an ordered list through the menu. The block becomes an ordered list, and
the toggle displays the corresponding icon. Pressing the toggle returns a paragraph and the bulleted
list icon. The next press creates a bulleted list.

#### SC-rtx9 — Heading and alignment via the toggle

In a paragraph, the heading toggle shows H1 and creates an H1 when pressed. After H2 is selected
through the menu, the toggle shows H2; undoing it returns a paragraph and the default H1 action. In
a paragraph without a selected alignment, the alignment toggle applies centering. Undoing returns
left alignment and the centering action. Selecting another alignment through the menu is applied to
the block and displayed on the toggle.
