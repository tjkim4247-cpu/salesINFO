-- Preserve the original request separately from the parts selected after consultation.
ALTER TABLE field_visits ADD COLUMN samplePlanJson TEXT NOT NULL DEFAULT '';
