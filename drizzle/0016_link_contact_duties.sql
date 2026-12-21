INSERT INTO contact_duties (id, name)
SELECT 'CD-' || upper(hex(randomblob(16))), MIN(trim(responsibility))
FROM contacts
WHERE dutyId IS NULL AND trim(responsibility) <> ''
GROUP BY trim(responsibility) COLLATE NOCASE
ON CONFLICT (name) DO NOTHING;
--> statement-breakpoint
UPDATE contacts
SET dutyId = (SELECT id FROM contact_duties WHERE name = trim(contacts.responsibility))
WHERE dutyId IS NULL AND trim(responsibility) <> '';
