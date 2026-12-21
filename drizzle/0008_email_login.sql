CREATE TABLE email_login_requests (
  email TEXT PRIMARY KEY NOT NULL,
  tokenHash TEXT UNIQUE NOT NULL,
  browserHash TEXT NOT NULL,
  expiresAt INTEGER NOT NULL,
  resendAfter INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX email_login_expiry ON email_login_requests (expiresAt);
--> statement-breakpoint
CREATE TABLE email_sessions (
  tokenHash TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  memberId TEXT NOT NULL REFERENCES members(id),
  expiresAt INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX email_session_expiry ON email_sessions (expiresAt);
--> statement-breakpoint
CREATE INDEX email_session_email ON email_sessions (email);
