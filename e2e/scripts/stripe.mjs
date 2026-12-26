import { spawnSync } from "node:child_process";

/** Each action after an overdue period needs its own stand, because it applies to every tenant. */
const stands = {
  free: [
    "platform/billing-stripe.spec.ts",
    "platform/billing-stripe-payments.spec.ts",
    "services/billing/browser/stripe-checkout.spec.ts",
    "services/billing/browser/stripe-payments.spec.ts",
  ],
  hold: ["services/billing/browser/stripe-hold.spec.ts"],
};

const [topology = "monolith", only] = process.argv.slice(2);
if (only && !Object.hasOwn(stands, only)) {
  throw new Error("Usage: yarn e2e:stripe [monolith|distributed] [free|hold]");
}
for (const action of only ? [only] : Object.keys(stands)) {
  const { status } = spawnSync(
    process.execPath,
    ["e2e/scripts/run.mjs", topology, ...stands[action], "--workers=4"],
    { stdio: "inherit", env: { ...process.env, E2E_STRIPE: action } },
  );
  if (status !== 0) {
    process.exitCode = 1;
  }
}
