ALTER TABLE leads ADD COLUMN phone TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE leads ADD COLUMN application TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE leads ADD COLUMN modelInterest TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE leads ADD COLUMN monthlyQty INTEGER;
--> statement-breakpoint
ALTER TABLE leads ADD COLUMN launchOn TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE field_visits ADD COLUMN modelInterest TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE field_visits ADD COLUMN monthlyQty INTEGER;
--> statement-breakpoint
ALTER TABLE field_visits ADD COLUMN launchOn TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE field_visits ADD COLUMN disposition TEXT NOT NULL DEFAULT '진행' CHECK(disposition IN ('진행','보류','종료'));
--> statement-breakpoint
ALTER TABLE field_visits ADD COLUMN dispositionNote TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE field_visits ADD COLUMN reorderDue TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE pack_design_events (
 id TEXT PRIMARY KEY, requestId TEXT NOT NULL, visitId TEXT NOT NULL REFERENCES field_visits(id),
 stage TEXT NOT NULL, title TEXT NOT NULL, spec TEXT NOT NULL, documentRef TEXT NOT NULL, revision INTEGER NOT NULL,
 sampleId TEXT REFERENCES field_samples(id), assignee TEXT NOT NULL REFERENCES members(id),
 due TEXT NOT NULL, actor TEXT NOT NULL REFERENCES members(id), createdAt TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX pack_design_request ON pack_design_events(visitId,requestId);
--> statement-breakpoint
CREATE TABLE pack_reorders (
 id TEXT PRIMARY KEY, visitId TEXT NOT NULL REFERENCES field_visits(id), dealId TEXT NOT NULL UNIQUE REFERENCES deals(id),
 priorId TEXT REFERENCES pack_reorders(id), owner TEXT NOT NULL REFERENCES members(id),
 orderedOn TEXT NOT NULL, deliveryOn TEXT NOT NULL, reference TEXT NOT NULL, itemsJson TEXT NOT NULL,
 taxRate INTEGER NOT NULL, net INTEGER NOT NULL, tax INTEGER NOT NULL, total INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX pack_reorder_visit ON pack_reorders(visitId,orderedOn);
--> statement-breakpoint
ALTER TABLE tickets ADD COLUMN fieldOrderId TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE tickets ADD COLUMN fieldItemCode TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE tickets ADD COLUMN issueKind TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE pack_contacts (
 id TEXT PRIMARY KEY, visitId TEXT NOT NULL REFERENCES field_visits(id), actor TEXT NOT NULL REFERENCES members(id),
 occurredOn TEXT NOT NULL, channel TEXT NOT NULL, note TEXT NOT NULL, nextAction TEXT NOT NULL, due TEXT NOT NULL,
 orderId TEXT UNIQUE, createdAt TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX pack_contacts_visit ON pack_contacts(visitId, occurredOn);
--> statement-breakpoint
UPDATE leads SET phone=v.contactPhone, application=v.purpose
FROM field_visits AS v WHERE v.leadId=leads.id;
