CREATE TABLE contracts (
  id TEXT PRIMARY KEY NOT NULL,
  dealId TEXT NOT NULL REFERENCES deals(id),
  accountId TEXT NOT NULL REFERENCES accounts(id),
  quoteId TEXT REFERENCES quotes(id),
  owner TEXT NOT NULL REFERENCES members(id),
  title TEXT NOT NULL,
  reference TEXT NOT NULL,
  startsOn TEXT NOT NULL,
  endsOn TEXT NOT NULL,
  renewalOn TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  status TEXT NOT NULL CHECK (status IN ('준비','유효','종료')),
  note TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX contracts_account ON contracts (accountId, startsOn);
--> statement-breakpoint
CREATE INDEX contracts_deal ON contracts (dealId);
--> statement-breakpoint
ALTER TABLE tickets ADD COLUMN contractId TEXT REFERENCES contracts(id);
--> statement-breakpoint
ALTER TABLE tickets ADD COLUMN firstResponseDue TEXT;
--> statement-breakpoint
CREATE TABLE followups (
  id TEXT PRIMARY KEY NOT NULL,
  targetKind TEXT NOT NULL CHECK (targetKind IN ('lead','account','deal','ticket','contract')),
  targetId TEXT NOT NULL,
  accountId TEXT REFERENCES accounts(id),
  owner TEXT NOT NULL REFERENCES members(id),
  title TEXT NOT NULL,
  due TEXT NOT NULL,
  note TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('대기','완료')),
  completedAt TEXT,
  originKey TEXT UNIQUE,
  version INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX followups_assignee ON followups (owner, status, due);
--> statement-breakpoint
CREATE INDEX followups_target ON followups (targetKind, targetId);
