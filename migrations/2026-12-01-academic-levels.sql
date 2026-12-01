CREATE TABLE IF NOT EXISTS mednexus_content_academic_levels (
  group_kind TEXT NOT NULL CHECK (group_kind IN ('mcq_module', 'theory_module', 'theory_year_discipline')),
  group_id TEXT NOT NULL,
  class_levels TEXT[] NOT NULL CHECK (cardinality(class_levels) > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_kind, group_id)
);

ALTER TABLE mednexus_game_rooms ADD COLUMN IF NOT EXISTS academic_level TEXT;
ALTER TABLE mednexus_group_study_rooms ADD COLUMN IF NOT EXISTS academic_level TEXT;
