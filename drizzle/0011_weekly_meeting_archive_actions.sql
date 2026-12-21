ALTER TABLE weekly_meeting_archives ADD COLUMN actionSnapshotId TEXT;

CREATE TABLE weekly_meeting_archive_actions (
  archiveWeek TEXT NOT NULL REFERENCES weekly_meeting_archives(weekStart) ON DELETE CASCADE,
  actionId TEXT NOT NULL,
  sourceWeek TEXT NOT NULL,
  title TEXT NOT NULL,
  owner TEXT NOT NULL,
  ownerName TEXT NOT NULL,
  due TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('대기','완료','취소')),
  completedAt TEXT,
  note TEXT NOT NULL,
  PRIMARY KEY (archiveWeek, actionId)
);
