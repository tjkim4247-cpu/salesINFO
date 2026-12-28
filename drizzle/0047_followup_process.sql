-- Retain the business step and record IDs when a task is rescheduled or renamed.
ALTER TABLE followups ADD COLUMN processRef TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TRIGGER prevent_duplicate_meeting_change
BEFORE UPDATE OF status,owner,title,due ON weekly_meeting_actions
WHEN NEW.status='대기' AND (OLD.status<>NEW.status OR OLD.owner<>NEW.owner
  OR OLD.due<>NEW.due OR OLD.title<>NEW.title)
BEGIN
  SELECT RAISE(ABORT,'duplicate_meeting_action')
  WHERE EXISTS (SELECT 1 FROM weekly_meeting_actions m WHERE m.id<>NEW.id
    AND m.weekStart=NEW.weekStart AND m.status='대기' AND m.owner=NEW.owner AND m.due=NEW.due
    AND lower(replace(m.title,' ',''))=lower(replace(NEW.title,' ','')));
END;
