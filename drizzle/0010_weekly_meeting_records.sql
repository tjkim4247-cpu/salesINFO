ALTER TABLE weekly_meeting_archives ADD COLUMN evidenceCoverage INTEGER NOT NULL DEFAULT 0 CHECK (evidenceCoverage BETWEEN 0 AND 3);

CREATE TABLE weekly_meeting_records (
  weekStart TEXT NOT NULL REFERENCES weekly_meeting_archives(weekStart) ON DELETE CASCADE,
  selected INTEGER NOT NULL CHECK (selected IN (0, 1)),
  recordId TEXT NOT NULL,
  metric TEXT NOT NULL CHECK (metric IN ('leads', 'won', 'lost')),
  happened TEXT NOT NULL,
  title TEXT NOT NULL,
  company TEXT NOT NULL,
  owner TEXT NOT NULL,
  ownerName TEXT NOT NULL,
  state TEXT NOT NULL,
  amount INTEGER NOT NULL,
  source TEXT,
  nextDate TEXT,
  note TEXT,
  PRIMARY KEY (weekStart, selected, recordId)
);
