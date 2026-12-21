CREATE TABLE members (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'member'))
);
--> statement-breakpoint
CREATE TABLE accounts (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  nameKey TEXT NOT NULL UNIQUE,
  industry TEXT NOT NULL,
  contact TEXT NOT NULL,
  email TEXT NOT NULL,
  owner TEXT NOT NULL REFERENCES members(id),
  version INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE contacts (
  accountId TEXT NOT NULL REFERENCES accounts(id),
  contactKey TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  PRIMARY KEY (accountId, contactKey)
);
--> statement-breakpoint
CREATE TABLE deals (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  accountId TEXT NOT NULL REFERENCES accounts(id),
  owner TEXT NOT NULL REFERENCES members(id),
  stage TEXT NOT NULL CHECK (stage IN ('발굴','상담','제안','협상','수주','실주')),
  amount INTEGER NOT NULL CHECK (amount BETWEEN 1 AND 99999999),
  close TEXT NOT NULL,
  next TEXT NOT NULL,
  outcome TEXT NOT NULL,
  closedAt TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX deals_account ON deals (accountId);
--> statement-breakpoint
CREATE TABLE leads (
  id TEXT PRIMARY KEY NOT NULL,
  company TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  source TEXT NOT NULL,
  owner TEXT NOT NULL REFERENCES members(id),
  status TEXT NOT NULL CHECK (status IN ('신규','연락 중','검토 완료','전환 완료')),
  note TEXT NOT NULL,
  date TEXT NOT NULL,
  followUp TEXT NOT NULL,
  accountId TEXT REFERENCES accounts(id),
  dealId TEXT UNIQUE REFERENCES deals(id),
  version INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE tickets (
  id TEXT PRIMARY KEY NOT NULL,
  accountId TEXT NOT NULL REFERENCES accounts(id),
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('접수','처리 중','고객 답변 대기','해결')),
  priority TEXT NOT NULL CHECK (priority IN ('긴급','높음','보통')),
  owner TEXT NOT NULL REFERENCES members(id),
  source TEXT NOT NULL,
  due TEXT NOT NULL,
  note TEXT NOT NULL,
  resolution TEXT NOT NULL,
  firstResponseAt TEXT,
  resolvedAt TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX tickets_account ON tickets (accountId);
--> statement-breakpoint
CREATE TABLE activities (
  id TEXT PRIMARY KEY NOT NULL,
  accountId TEXT REFERENCES accounts(id),
  recordId TEXT NOT NULL,
  type TEXT NOT NULL,
  text TEXT NOT NULL,
  owner TEXT NOT NULL REFERENCES members(id),
  date TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX activities_record ON activities (recordId, date);
--> statement-breakpoint
CREATE INDEX activities_account ON activities (accountId, date);
