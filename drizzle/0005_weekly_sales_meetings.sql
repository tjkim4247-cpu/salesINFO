CREATE TABLE weekly_meeting_minutes (
  weekStart TEXT PRIMARY KEY NOT NULL,
  minutes TEXT NOT NULL,
  updatedBy TEXT NOT NULL REFERENCES members(id),
  updatedAt TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE weekly_meeting_actions (
  id TEXT PRIMARY KEY NOT NULL,
  weekStart TEXT NOT NULL,
  owner TEXT NOT NULL REFERENCES members(id),
  title TEXT NOT NULL,
  due TEXT NOT NULL,
  note TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('대기','완료','취소')),
  completedAt TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX weekly_meeting_actions_week ON weekly_meeting_actions (weekStart, due);
--> statement-breakpoint
CREATE INDEX leads_date ON leads (date);
--> statement-breakpoint
CREATE INDEX deals_closed_at ON deals (closedAt);
