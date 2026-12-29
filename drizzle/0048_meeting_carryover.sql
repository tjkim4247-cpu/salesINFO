-- Existing duplicates stay available for comparison and manual resolution.
-- Only explicit separate registrations share a group with an earlier action.
ALTER TABLE weekly_meeting_actions ADD COLUMN separateFrom TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX meeting_pending_by_owner_due ON weekly_meeting_actions(owner,due) WHERE status='대기';
--> statement-breakpoint
DROP TRIGGER IF EXISTS prevent_duplicate_meeting_change;
--> statement-breakpoint
CREATE TRIGGER prevent_duplicate_meeting_change
BEFORE UPDATE OF status,owner,title,due ON weekly_meeting_actions
WHEN NEW.status='대기' AND (OLD.status<>NEW.status OR OLD.owner<>NEW.owner
  OR OLD.due<>NEW.due OR OLD.title<>NEW.title)
BEGIN
  SELECT RAISE(ABORT,'duplicate_meeting_action')
  WHERE EXISTS (SELECT 1 FROM weekly_meeting_actions m WHERE m.id<>NEW.id
    AND m.status='대기' AND m.owner=NEW.owner AND m.due=NEW.due
    AND lower(replace(m.title,' ',''))=lower(replace(NEW.title,' ',''))
    AND coalesce(nullif(m.separateFrom,''),m.id)<>coalesce(nullif(NEW.separateFrom,''),NEW.id));
END;
