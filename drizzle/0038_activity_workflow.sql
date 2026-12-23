ALTER TABLE activities ADD COLUMN occurredAt TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE quick_entries ADD COLUMN independent INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE followup_history ADD COLUMN reason TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE meeting_followup_history ADD COLUMN reason TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX followups_customer_schedule ON followups(accountId, status, due, owner);
--> statement-breakpoint
ALTER TABLE activities ADD COLUMN replyDeliveryId TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
-- Preserve pre-existing duplicates on upgrade/restore. Guard changes at write time,
-- including calendar, lead and visit rescheduling in concurrent sessions.
CREATE TRIGGER prevent_duplicate_schedule
BEFORE UPDATE OF status, owner, title, due ON followups
WHEN NEW.status='대기' AND (OLD.status<>NEW.status OR OLD.owner<>NEW.owner
  OR OLD.due<>NEW.due OR OLD.title<>NEW.title)
BEGIN
  SELECT RAISE(ABORT,'duplicate_pending_schedule')
  WHERE EXISTS (SELECT 1 FROM followups f WHERE f.status='대기' AND f.id<>NEW.id
    AND f.owner=NEW.owner AND f.due=NEW.due
    AND lower(replace(f.title,' ',''))=lower(replace(NEW.title,' ',''))
    AND (f.targetId=NEW.targetId OR (f.accountId=NEW.accountId
      AND (f.targetKind='account' OR NEW.targetKind='account'))));
END;
