---
"@zaytra/cli": patch
---

- `zaytra dev` stops bootstrap on `SIGTERM` and `SIGHUP` as well as `SIGINT`, kills it if it does
  not stop within 10 seconds, and does not leave it running when the CLI exits.
- Generated resolver types accept a `Date` for a `DateTime` result.
- `zaytra add admin` installs every library the shell shares with modules, including
  `react-hook-form`, `ag-grid-community` and `ag-grid-react`, so `DataGrid<T>` column callbacks get
  the row type.
- `zaytra specs validate` lets an accepted project spec include a draft platform spec.
