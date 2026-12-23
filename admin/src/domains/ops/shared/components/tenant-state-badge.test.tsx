import { renderToStaticMarkup } from "react-dom/server";
import { IntlProvider } from "react-intl";
import { describe, expect, it } from "vitest";
import { TenantHoldBadges, hasOperatorHold } from "./tenant-state-badge";

const hold = (source: string, active = true) => ({
  source,
  active,
  generation: 1,
  changedAt: "2026-12-01T00:00:00.000Z",
  reason: "Review",
});

describe("Tenant holds as IAM reports them", () => {
  it("recognizes the upper-case operator source so the hold can be cleared", () => {
    expect(hasOperatorHold({ holds: [hold("OPERATOR")] })).toBe(true);
    expect(hasOperatorHold({ holds: [hold("OPERATOR", false), hold("BILLING")] })).toBe(false);
  });

  it("names operator and billing holds", () => {
    const html = renderToStaticMarkup(
      <IntlProvider locale="en" defaultLocale="en" onError={() => undefined}>
        <TenantHoldBadges state={{ holds: [hold("OPERATOR"), hold("BILLING")] }} />
      </IntlProvider>,
    );
    expect(html).toContain("Operator hold");
    expect(html).toContain("Billing hold");
  });
});
