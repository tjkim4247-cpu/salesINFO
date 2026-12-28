-- A task can belong to a particular consultation even when its CRM target is
-- the account. Only the appointment mirrors the consultation's next action.
ALTER TABLE followups ADD COLUMN visitId TEXT REFERENCES field_visits(id) DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
ALTER TABLE followups ADD COLUMN visitPlan INTEGER NOT NULL DEFAULT 0 CHECK (visitPlan IN (0,1) AND (visitPlan=0 OR visitId IS NOT NULL));
--> statement-breakpoint
CREATE INDEX followups_visit ON followups(visitId, status);
--> statement-breakpoint
CREATE UNIQUE INDEX followups_pending_visit_plan ON followups(visitId) WHERE visitPlan=1 AND status='대기';
--> statement-breakpoint
-- Match the insert rule on reschedules. The same buyer may have two requests.
DROP TRIGGER prevent_duplicate_schedule;
--> statement-breakpoint
CREATE TRIGGER prevent_duplicate_schedule
BEFORE UPDATE OF status, owner, title, due ON followups
WHEN NEW.status='대기' AND (OLD.status<>NEW.status OR OLD.owner<>NEW.owner
  OR OLD.due<>NEW.due OR OLD.title<>NEW.title)
BEGIN
  SELECT RAISE(ABORT,'duplicate_pending_schedule')
  WHERE EXISTS (SELECT 1 FROM followups f WHERE f.status='대기' AND f.id<>NEW.id
    AND f.owner=NEW.owner AND f.due=NEW.due
    AND lower(replace(f.title,' ',''))=lower(replace(NEW.title,' ',''))
    AND CASE WHEN f.visitId IS NOT NULL AND NEW.visitId IS NOT NULL THEN f.visitId=NEW.visitId
      ELSE f.targetId=NEW.targetId OR (f.accountId=NEW.accountId AND (f.targetKind='account' OR NEW.targetKind='account')) END);
END;
--> statement-breakpoint
CREATE TRIGGER visit_contact_date AFTER UPDATE OF due ON field_visits
WHEN NEW.leadId IS NOT NULL AND NEW.due<>OLD.due
BEGIN
  UPDATE leads SET followUp=NEW.due,version=version+1 WHERE id=NEW.leadId AND followUp IS NOT NEW.due;
END;
