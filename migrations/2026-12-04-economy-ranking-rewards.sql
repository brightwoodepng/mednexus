BEGIN;

ALTER TABLE mednexus_economy_seasons
  ADD COLUMN IF NOT EXISTS ranking_reward_rules jsonb NOT NULL DEFAULT '{}';

ALTER TABLE mednexus_economy_reward_runs
  DROP CONSTRAINT IF EXISTS mednexus_economy_reward_runs_reward_type_check,
  ADD CONSTRAINT mednexus_economy_reward_runs_reward_type_check
    CHECK (reward_type IN ('weekly', 'monthly', 'alltime', 'seasonal'));

ALTER TABLE mednexus_economy_gifts DROP CONSTRAINT IF EXISTS mednexus_economy_gifts_reason_check;
ALTER TABLE mednexus_economy_config_revisions DROP CONSTRAINT IF EXISTS mednexus_economy_config_revisions_reason_check;

INSERT INTO mednexus_schema_migrations(version)
VALUES ('2026-12-04-economy-ranking-rewards')
ON CONFLICT DO NOTHING;

COMMIT;
