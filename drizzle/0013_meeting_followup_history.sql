CREATE TABLE meeting_followup_history (
  followupId TEXT NOT NULL REFERENCES weekly_meeting_actions (id),
  version INTEGER NOT NULL,
  actorId TEXT NOT NULL,
  actorName TEXT NOT NULL,
  changedAt TEXT NOT NULL,
  ownerBefore TEXT NOT NULL,
  ownerAfter TEXT NOT NULL,
  ownerBeforeName TEXT NOT NULL,
  ownerAfterName TEXT NOT NULL,
  dueBefore TEXT NOT NULL,
  dueAfter TEXT NOT NULL,
  statusBefore TEXT NOT NULL,
  statusAfter TEXT NOT NULL,
  PRIMARY KEY (followupId, version),
  CHECK (ownerBefore <> ownerAfter OR dueBefore <> dueAfter OR statusBefore <> statusAfter)
);
