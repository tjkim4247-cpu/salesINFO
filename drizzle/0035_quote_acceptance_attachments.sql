ALTER TABLE quotes ADD COLUMN acceptedOn TEXT NOT NULL DEFAULT '';

CREATE TABLE record_attachments (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, recordId TEXT NOT NULL,
  name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
  owner TEXT NOT NULL REFERENCES members(id), createdAt TEXT NOT NULL
);
CREATE INDEX attachments_by_record ON record_attachments(kind, recordId, createdAt);
CREATE TABLE attachment_chunks (
  attachmentId TEXT NOT NULL REFERENCES record_attachments(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL, encoded TEXT NOT NULL, PRIMARY KEY (attachmentId, seq)
);
