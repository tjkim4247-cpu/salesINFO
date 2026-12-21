CREATE TABLE signup_domains (
  domain TEXT PRIMARY KEY NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE signup_applications (
  email TEXT PRIMARY KEY NOT NULL,
  domain TEXT NOT NULL REFERENCES signup_domains(domain),
  displayName TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  submittedAt TEXT NOT NULL,
  reviewedAt TEXT,
  reviewedBy TEXT REFERENCES members(id),
  version INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
ALTER TABLE email_login_requests ADD COLUMN purpose TEXT NOT NULL DEFAULT 'login' CHECK (purpose IN ('login', 'signup'));
--> statement-breakpoint
ALTER TABLE email_login_requests ADD COLUMN signupDomain TEXT;
--> statement-breakpoint
ALTER TABLE email_login_requests ADD COLUMN applicantName TEXT;
--> statement-breakpoint
CREATE INDEX email_login_signup_limits ON email_login_requests (purpose, signupDomain, expiresAt);
