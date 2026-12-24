-- The result task and the task discussed during a call can be different.
ALTER TABLE quick_entries ADD COLUMN sourceTaskId TEXT REFERENCES followups(id);
--> statement-breakpoint
ALTER TABLE quick_entries ADD COLUMN taskAction TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE quick_entries ADD COLUMN stageChange TEXT NOT NULL DEFAULT '';
