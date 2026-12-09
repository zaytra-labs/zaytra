// The clock is changed only in the child schedules runtime. Timers and PostgreSQL stay real.
const RealDate = Date;
const offset = Number(process.env.E2E_CLOCK_OFFSET_MS);
if (!Number.isFinite(offset)) {
  throw new Error("E2E_CLOCK_OFFSET_MS is required");
}
globalThis.Date = new Proxy(RealDate, {
  construct(target, args) {
    return Reflect.construct(target, args.length ? args : [RealDate.now() + offset]);
  },
  apply() {
    return new RealDate(RealDate.now() + offset).toString();
  },
  get(target, key) {
    return key === "now" ? () => RealDate.now() + offset : Reflect.get(target, key);
  },
});
