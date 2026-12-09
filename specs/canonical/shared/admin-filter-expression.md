---
id: "x8d2"
type: shared
title: Admin list filter expression
status: draft
owners:
  - admin
depends_on:
  - "[[specs/canonical/shared/admin-where-filters]]"
tags:
  - admin
  - filters
---

## Requirements

### BR-nx6t — A text filter offers exact and partial matching

For text fields, Admin must offer the operators "Is", "Is not", "Contains", "Does not contain",
"Starts with", "Does not start with", "Ends with", and "Does not end with". Partial matching must
ignore case. Negative operators must include records with an empty value. Fields with an explicitly
restricted set of operators must keep that restriction.

#### SC-nx6t — Choosing how to compare text

An administrator opens the name filter and selects "Starts with" for the value "Rep". The list
contains records named "Report" and "report quarterly", but not "Annual report". When "Does not
start with" is selected, the list contains "Annual report" and a record without a name.

#### SC-m9td — Exact comparison and suffix

An administrator sets "Is" for the value "Report" and sees the record with exactly that name. When
"Ends with" is selected for the value "report", they also see "Annual report" regardless of case;
"Does not end with" returns records with a different ending and records without a name.

### BR-4wvz — Adjacent filters are joined by an AND or OR connector

Between adjacent list filters, including the text search token, an `AND` or `OR` connector must be
displayed. A new filter must be added with the `AND` connector, and clicking a connector must toggle
its value. The `AND` connector must bind tighter than `OR`, so a list of filters with connectors
means an `OR` of groups joined by `AND`. Parentheses, nested groups, and group negation are not
supported. Non-removable filters do not take part in connectors and are combined with the whole
expression through `AND`. For a list whose API does not support logical operators, connectors are
not displayed and all filters are combined through `AND`.

#### SC-4wvz — AND takes precedence over OR

An administrator adds the filters `Author = Smith`, `Name contains report`, and
`Name contains contract` and toggles the second connector to `OR`. The list contains documents by
the author Smith with "report" in the name and all documents with "contract" in the name.

#### SC-1lx7 — The connector of a new filter and toggling it

One filter is selected in the list. An administrator adds a second filter: the `AND` connector is
displayed between them. Clicking the connector changes it to `OR`, and clicking again changes it
back to `AND`.

#### SC-v4r8 — A connector between search and a filter

An administrator enters a text search and adds a filter. `AND` is displayed between the search token
and the filter; toggling the connector to `OR` shows records matching the search or the filter. The
same result is available when the search is added after the filter. The connector is preserved when
a copied link is opened.

### BR-u3qv — Removing a filter removes the adjacent connector

When a filter is removed, the connector before it must be removed, and when the first filter is
removed, the connector after it. Connectors between the remaining filters must not change.

#### SC-u3qv — Removing the middle and the first filter

The filters `A AND B OR C` are selected. After `B` is removed, the expression becomes `A OR C`.
After `A` is removed from the original expression, it becomes `B OR C`.

### BR-b5zw — Connectors are stored in the URL

The filter state in the URL must preserve the order of filters, repeated filters with the same field
and operator, and the connectors between them. Restoring from the URL must produce the same
expression. URL entries that do not match the filter schema must be discarded without a page error.

#### SC-b5zw — Restoring an expression from a link

An administrator selects `Tags = draft AND Tags = urgent OR Author = Smith` and opens the copied
link in a new tab. The page shows the same three filters in the same order with the same connectors,
and the list query matches the original one.

### BR-cbw1 — Conditions on an element relation refer to one element

For a list relation in `element` mode, all expression conditions on this relation must refer to one
of its elements: one document version, one approval row of that version. The condition "one element
with A, another element with B" cannot be expressed.

#### SC-cbw1 — Size and name match different versions

A document's version "Draft" has size 50, and its version "Final" has size 150. The filter
`Versions.Size > 100 AND Versions.Name contains draft` does not find the document.

#### SC-16sn — Size and department match different versions

A document's version larger than 100 has no approval from the "Finance" department, and a smaller
version does. The filter `Versions.Size > 100 AND Versions.Approvals.Department = Finance` does not
find the document.

#### SC-oes6 — Department and signature count match different approval rows

A version has an approval row of the "Finance" department with 0 signatures and a row of the "Legal"
department with 5 signatures. The filter
`Versions.Approvals.Department = Finance AND Versions.Approvals.Signatures > 0` does not find the
document.

#### SC-kvl3 — Contradictory conditions on one version

The filter `Versions.Size > 100 AND Versions.Size < 50` gives an empty list, even if the document
has versions larger than 100 and smaller than 50.

### BR-ps5u — Membership relation filters are checked independently

For a list relation in `membership` mode, each filter must be checked by a separate condition on the
existence or absence of an element and must not be merged with other filters on this relation.
Inside an owner element, such a filter must refer to the same owner element as the other conditions
on it.

#### SC-ps5u — Two tags

A document has the tags draft and urgent. The filter `Tags = draft AND Tags = urgent` finds the
document; the filter `Tags = draft AND Tags = urgent AND Tags not one of archive` also finds it if
the document has no archive tag.

#### SC-a9wu — Labels of one version

One version has the labels red and M selected, another version of the same document has blue and L.
The filter `Versions.Labels = red AND Versions.Labels = M` finds the document, and the filter
`Versions.Labels = red AND Versions.Labels = L` does not.

### BR-dt3r — OR is expanded so that relation conditions refer to one element

`OR` between conditions of one element relation must stay inside the existence condition of its
element. `OR` that mixes conditions of different levels must be expanded into branches, in each of
which the relation conditions refer to one element. A branch without conditions on the relation must
not require the existence of its element.

#### SC-dt3r — OR on one relation

The filter
`Versions.Size > 100 AND Versions.Name contains red OR Versions.Size > 100 AND Versions.Name contains blue`
finds documents that have a version larger than 100 with red or blue in the name, and builds one
condition on versions with `_or` inside.

#### SC-k36c — Mixed OR

The filter `Versions.Size > 100 AND Versions.Name contains red OR Author = Smith` finds documents by
the author Smith without versions and documents with a version larger than 100 and red in the name.

### BR-xii5 — Negation refers to the last relation of the filter

The relation operators "Not one of" and "None" must select rows that have no counted relation
element with the selected identifier or have no counted elements at all. For a single optional
relation, "Not one of" and "None" must include a missing relation, a relation to a deleted entity,
and a relation to an entity of another project. Negation of a nested relation must refer to an
element of the outer relation: `Versions.Approvals.Department not one of Finance` means "there is a
version without an approval row of the Finance department", and the operator caption must reflect
this. Independent negations must not be merged into one. A scalar negation inside a list relation
must be a condition on its element, not on the relation, and must include elements with an empty
value.

#### SC-xii5 — A nested negation refers to the same version

A document's version larger than 100 has an approval from the "Finance" department, and a smaller
version does not. The filter
`Versions.Size > 100 AND Versions.Approvals.Department not one of Finance` does not find the
document.

#### SC-pqmb — A single nested negation

A document has one version with an approval from the "Finance" department and one version without
approvals. The filters `Versions.Approvals.Department not one of Finance` and
`Versions.Approvals: None` find the document, because there is a version without an approval from
the "Finance" department.

#### SC-a0xh — Independent negations

A document has the tag archive and does not have the tag draft. The filter
`Tags not one of archive AND Tags not one of draft` does not find the document.

#### SC-1kju — Scalar negation inside a list

A document has the versions "Draft" and "Final". The filter `Versions.Name does not contain draft`
finds the document, because there is a version whose name does not contain "draft".

#### SC-fmav — Negation includes an empty value

A document's only version has no name. The filter `Versions.Name does not contain draft` finds the
document.

#### SC-2zbi — Empty list and missing relation

The first document has no tags, and the second has the tag draft. The filter `Tags: Exists` finds
the second document, and the filter `Tags: None` the first. For a document without a folder, the
filter `Folder not one of Contracts` is satisfied, and `Folder = Contracts` is not.

### BR-18i2 — Entity selection operators depend on the relation kind

A related entity selection filter must offer the operators "One of" and "Not one of", and for an
optional single relation and for a list relation also "Exists" and "None". For a mandatory single
relation, "Exists" and "None" are not offered. A multiple selection within one filter means "any of
the selected" and must not go beyond the element scope of its relation.

#### SC-18i2 — Several departments in one filter

A version larger than 100 has no approvals, and a smaller version has an approval from the "Legal"
department. The filter `Versions.Size > 100 AND Versions.Approvals.Department = Finance or Legal`
does not find the document.

### BR-xbxa — The built condition is deterministic and does not lose conditions

Equivalent expressions that differ only in the order of `AND` and `OR` operands must produce the
same `where` and the same result. Repeated conditions on one field must not overwrite each other.

#### SC-xbxa — Reordering filters

The expressions `Author = Smith AND Versions.Size > 100` and
`Versions.Size > 100 AND Author = Smith` produce a byte-for-byte identical `where`.

#### SC-1ome — Repeated condition on one field

The filter `Name contains report AND Name contains annual` finds only documents whose name contains
both words.

### BR-yyfx — Admin checks filter complexity before sending

Admin must check the built `where` against the same limits on conditions, `_in` values, logical
nodes, and their depth as the service, and also limit the number of `AND` groups at one level after
`OR` expansion to 16. If a limit is exceeded, Admin must not send the request and must show a
message asking to simplify the filter.

#### SC-yyfx — Group limit exceeded

An administrator composes an expression whose expansion gives 17 `AND` groups at one level. The list
request is not sent, and a request to simplify the filter is displayed at the filters.

#### SC-87p3 — Overall limit exceeded

An administrator selects 101 values in one filter. The request is not sent, and a request to
simplify the filter is displayed.

### BR-nc7b — Context conditions are combined with the expression through AND

Non-removable filters, picker context constraints, and server conditions must be combined with the
filter and text search expression through `AND` as separate conditions and must not change when the
filters and connectors change.

#### SC-nc7b — A picker with excluded documents

A document picker excludes already selected documents. An administrator enters a search and selects
filters with an `OR` connector. Already selected documents do not appear in any branch of the
result.

### BR-8b6n — The filter bar is fully keyboard-operable

The filter bar must allow adding, editing, and removing filters, connectors, and the text search
without a mouse. Tab must move into the bar only to the filter input. Inside the bar, focus must
move with the left and right arrows across token parts (filter field, operator, value, remove
button), connectors, and the search token in display order. A text field reached with an arrow must
be highlighted entirely, the same as on hover, without editing the text; the next arrow press must
move to the adjacent part. Enter or Space on a highlighted field, as well as a mouse click, must
start editing with the caret at the end of the text; while editing, an arrow must move the caret and
move to the adjacent part only from the edge of the text, and Escape must return to the field
highlight. Focused parts of the bar must be highlighted with a background without a focus ring.
Escape on a highlighted token part must highlight the whole token; Backspace or Delete on a
highlighted token must remove the filter, unless it is non-removable, and Enter or the right arrow
must return focus to the filter field of that token. The operator and value menus must open with the
down arrow, Enter, or Space, and after a selection or Escape, focus must return to the filter bar.

#### SC-8b6n — Editing a filter without a mouse

The bar has the filter `Name contains report`, and focus is in the empty filter input. An
administrator presses the left arrow: the value "report" is highlighted entirely, and the next
presses move focus to the operator and the filter field without going through letters. Returning to
the value with the right arrow, they press Enter, delete the last letter, and press Escape: the
value is highlighted entirely again. The down arrow on the operator opens the menu, and selecting
"Is" closes it and keeps focus on the operator. The right arrow from the end of the value returns
focus to the filter input.

#### SC-bpkh — Removing a filter with the keyboard

An administrator edits a filter value and presses Escape twice: first the value field is
highlighted, then the whole token. Pressing Delete removes the filter together with the adjacent
connector, and focus returns to the filter input. For a non-removable filter, Delete changes
nothing. The same result is produced by Enter on the filter's remove button, which focus reaches
with an arrow; a non-removable filter has no such button.

#### SC-slh7 — Tab does not go through token parts

The bar has three filters and a text search. An administrator presses Tab from the previous field on
the page and lands in the filter input; the next Tab moves focus to the next page element after the
filter bar.
