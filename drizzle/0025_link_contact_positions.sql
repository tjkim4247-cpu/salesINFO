INSERT INTO contact_positions (id, name)
SELECT 'CP-' || upper(hex(randomblob(16))), MIN(name)
FROM (
  SELECT trim(contactPosition) AS name FROM accounts WHERE contactPositionId IS NULL
  UNION ALL
  SELECT trim(position) FROM contacts WHERE positionId IS NULL
) AS legacy
WHERE name <> ''
GROUP BY name COLLATE NOCASE
ON CONFLICT (name) DO NOTHING;
--> statement-breakpoint
UPDATE accounts
SET contactPositionId = (SELECT id FROM contact_positions WHERE name = trim(accounts.contactPosition))
WHERE contactPositionId IS NULL AND trim(contactPosition) <> '';
--> statement-breakpoint
UPDATE contacts
SET positionId = (SELECT id FROM contact_positions WHERE name = trim(contacts.position))
WHERE positionId IS NULL AND trim(position) <> '';
