---
"zaytra": patch
"@zaytra/cli": patch
---

`ServiceWorkflow` and `ServiceAggregateUpdateWorkflow` expose `this.config`, like the other base
classes of a service. The generated `#service` types `this.config` from the `config` schema of the
service.
