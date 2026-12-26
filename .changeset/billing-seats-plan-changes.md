---
"zaytra": minor
---

### Added

- Per-seat prices. Set `perSeat` on a subscription and name the product action that counts paid
  seats in `quantityAction`. New seats are charged from the next renewal.
- `returnUrls` lists product pages where checkout and the provider portal may return.
- `billingPlanChange` and `billingPlanKeep` upgrade a subscription once the prorated difference is
  paid, schedule a lower plan or the end of the subscription and remove the schedule.
- `billingPendingCheckout`, `billingDebts` and `billingInvoice` continue an unfinished checkout, pay
  an overdue invoice and open the invoice of a purchase.
- Owners change or cancel the plan, remove a scheduled change, open invoices, continue an unfinished
  checkout and pay open invoices on the Plan & Billing page of Admin.
- `overdue` sets the number of days before an unpaid organization is held or moved to the free
  profile.
- `automaticTax: false` turns off Stripe Tax in checkout.
- `billingAccount` returns the `providerName` to show and whether each organization needs another
  billing email (`uniqueEmail`). A Paddle session also has a `checkoutId`.

### Changed

- A local return address can also use `127.0.0.1` or `[::1]`.

### Breaking changes

- An organization with a current subscription can no longer start another subscription checkout.
  Such a request fails with `SUBSCRIPTION_EXISTS`. Use `billingPlanChange` to move to another plan.
- Starting a new subscription checkout closes the earlier unpaid ones, so their payment links stop
  working.
- `BillingCheckoutStatus` has a new value `FAILED` for a declined payment. Handle it wherever a
  product page lists all values.

### Upgrade notes

Run `zaytra db migrate` before starting Billing. The Stripe or Paddle key needs read access to
subscriptions for checkout and write access for plan changes and per-seat prices. Stripe also needs
read access to Customers, Payment Methods, PaymentIntents and Invoice Payments. Paddle also needs
write access to transactions.
