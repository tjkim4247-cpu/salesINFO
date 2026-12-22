CREATE TABLE eco_sample_requests (
  visitId TEXT PRIMARY KEY REFERENCES field_visits(id),
  channel TEXT NOT NULL CHECK(channel IN ('board','showroom')),
  articleNo TEXT UNIQUE,
  requestedJson TEXT NOT NULL,
  address TEXT NOT NULL,
  requestedAt TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT '접수',
  decisionsJson TEXT NOT NULL DEFAULT '[]',
  reviewedBy TEXT REFERENCES members(id),
  reviewedAt TEXT NOT NULL DEFAULT '',
  appointmentAt TEXT NOT NULL DEFAULT '',
  shippedOn TEXT NOT NULL DEFAULT '',
  tracking TEXT NOT NULL DEFAULT '',
  notifiedAt TEXT NOT NULL DEFAULT '',
  notifiedBy TEXT REFERENCES members(id)
);
