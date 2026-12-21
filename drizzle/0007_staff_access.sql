CREATE TABLE staff_access (
  email TEXT NOT NULL PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('manager','member')),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  memberId TEXT REFERENCES members(id),
  lastSeenAt TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
