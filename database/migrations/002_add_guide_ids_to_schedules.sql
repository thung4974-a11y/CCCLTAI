-- Migration: Add guide_ids column to tour_schedules to support multi-select HDVs
ALTER TABLE tour_schedules ADD COLUMN guide_ids TEXT NULL AFTER guide_id;
