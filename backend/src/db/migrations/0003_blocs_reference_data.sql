-- Blocs 01–11 (CDC §10) are reference data, present in every environment (not demo data).
-- Representatives are set by the Responsable (feature 004).
INSERT INTO blocs (number, updated_at)
SELECT n, now() FROM generate_series(1, 11) AS n
ON CONFLICT (number) DO NOTHING;
