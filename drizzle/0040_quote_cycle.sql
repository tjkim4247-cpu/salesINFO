ALTER TABLE activities ADD COLUMN replyResult TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE activities ADD COLUMN replyDue TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
UPDATE activities SET replyResult='부재중·연락 불가' WHERE replyDeliveryId<>'' AND id IN
  (SELECT id FROM quick_entries WHERE templateName='부재중' OR templateId='missed');
--> statement-breakpoint
ALTER TABLE field_orders ADD COLUMN varianceType TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE field_orders ADD COLUMN varianceNote TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE quotes ADD COLUMN previousId TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE quotes ADD COLUMN rootId TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE quotes ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE quotes ADD COLUMN requestedBy TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE quotes ADD COLUMN changeReason TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE UNIQUE INDEX quotes_one_successor ON quotes(previousId) WHERE previousId<>'';
--> statement-breakpoint
ALTER TABLE quotes ADD COLUMN poReference TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE quotes ADD COLUMN poDeliveryOn TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE quotes ADD COLUMN poDue TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE deals ADD COLUMN wonAmount INTEGER;
--> statement-breakpoint
ALTER TABLE quotes ADD COLUMN winBasis TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE quote_events ADD COLUMN deliveryChannel TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE quote_events ADD COLUMN replyDue TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE quote_events ADD COLUMN replyOwner TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE quote_deliveries ADD COLUMN replyDue TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE quote_deliveries ADD COLUMN replyOwner TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE quote_deliveries ADD COLUMN deliveryNote TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE quote_deliveries ADD COLUMN resendOf TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
DROP INDEX quote_delivery_active;
--> statement-breakpoint
CREATE UNIQUE INDEX quote_delivery_active ON quote_deliveries(quoteId, mode, resendOf) WHERE status<>'failed';
--> statement-breakpoint
CREATE UNIQUE INDEX quote_delivery_pending ON quote_deliveries(quoteId,mode) WHERE status IN ('sending','uncertain');
