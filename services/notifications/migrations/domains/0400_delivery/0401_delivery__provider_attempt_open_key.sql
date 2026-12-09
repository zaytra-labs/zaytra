-- For a (delivery, provider installation) pair, at most one attempt that did not
-- end with an error is allowed. An accepted, delivered, unknown or still running send blocks
-- a new one, so a deliverProvider retry after DBOS history deletion or a concurrent run does not
-- send the message a second time. A retry after FAILED is allowed.
CREATE UNIQUE INDEX "notification_delivery_attempt_provider_open_key"
  ON "notifications"."notification_delivery_attempts" ("delivery_id", "provider_slot_id")
  WHERE "provider_slot_id" IS NOT NULL AND "status" <> 'FAILED';
