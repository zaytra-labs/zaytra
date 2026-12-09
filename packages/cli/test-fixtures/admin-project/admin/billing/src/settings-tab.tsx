import { lazy, Suspense } from "react";

const Details = lazy(() => import("./details"));

export default function BillingSettingsTab() {
  return (
    <Suspense fallback={null}>
      <Details />
    </Suspense>
  );
}
