# Ant Design

## Test IDs for menu items

When adding test IDs to Ant Design `Dropdown` or `Menu` items, set `data-testid` directly on the
menu item object.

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
