CREATE TABLE weekly_meeting_archives (
  weekStart TEXT PRIMARY KEY NOT NULL,
  finalizedAt TEXT NOT NULL,
  finalizedBy TEXT NOT NULL REFERENCES members(id),
  finalizedByName TEXT NOT NULL,
  countsJson TEXT NOT NULL CHECK (json_valid(countsJson)),
  minutesJson TEXT CHECK (minutesJson IS NULL OR json_valid(minutesJson))
);
