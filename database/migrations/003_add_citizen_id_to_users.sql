-- Migration 003: Add citizen_id and citizen_id_masked to users table for Employee PII
ALTER TABLE users ADD COLUMN IF NOT EXISTS citizen_id TEXT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS citizen_id_masked VARCHAR(20) NULL;
