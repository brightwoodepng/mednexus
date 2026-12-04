import "server-only"
import { createHash, randomUUID } from "node:crypto"
import type { PoolClient } from "pg"
import { applyNPCredits } from "@/lib/np-ledger"
import { getActiveEconomyConfig } from "@/lib/economy-runtime-config"
import { rankingRewardLabels, rankingRewardWindow, type RankingRewardPeriod } from "@/lib/ranking-reward-periods"

export type RankingPrizeRule = { minimumQuestions: number; prizes: number[] }
export type RankingPrizeRules = Record<RankingRewardPeriod, RankingPrizeRule>
type RuleSource = { minimum_eligible_questions?: number; monthly_rewards?: number[]; ranking_reward_rules?: Partial<RankingPrizeRules> | null }

export function rankingPrizeRules(source: RuleSource | null): RankingPrizeRules {
  return {
    weekly: source?.ranking_reward_rules?.weekly ?? { minimumQuestions: 75, prizes: [0, 0, 0] },
    monthly: { minimumQuestions: source?.minimum_eligible_questions ?? 300, prizes: source?.monthly_rewards ?? [0, 0, 0] },
    alltime: source?.ranking_reward_rules?.alltime ?? { minimumQuestions: 300, prizes: [0, 0, 0] },
  }
}

export async function previewRankingRewards(client: PoolClient, period: RankingRewardPeriod, key: string, rule: RankingPrizeRule, seasonId: string) {
  const window = rankingRewardWindow(period, key)
  if (!window) throw new Error("Choose a completed month or a completed week beginning on Monday (UTC).")
  const { rows } = await client.query<{
    uid: string; name: string; total_xp: string; place: string; eligible_count: number
  }>(`WITH xp AS (
      SELECT user_id, SUM(amount)::bigint AS total_xp
      FROM mednexus_xp_transactions
      WHERE competitive = TRUE AND ($3 OR (amount > 0 AND season_id = $6))
        AND ($1::timestamptz IS NULL OR (created_at >= $1 AND created_at < $2))
      GROUP BY user_id
    ), activity AS (
      SELECT user_id, SUM(questions_answered) AS questions, SUM(correct_answers) AS correct
      FROM mednexus_daily_activity
      WHERE ($3 OR season_id = $6)
        AND ($7::text IS NULL OR (activity_date >= $7 AND activity_date < $8))
      GROUP BY user_id
    ), eligible AS (
      SELECT r.uid, r.name, xp.total_xp,
        ROW_NUMBER() OVER (ORDER BY xp.total_xp DESC,
          CASE WHEN $3 THEN COALESCE(ROUND(100.0 * activity.correct / NULLIF(activity.questions, 0)), 0)
            WHEN activity.questions >= 50 THEN activity.correct::numeric / NULLIF(activity.questions, 0)
            ELSE 0 END DESC, r.uid) AS place,
        COUNT(*) OVER ()::int AS eligible_count
      FROM mednexus_registered_users r
      JOIN xp ON xp.user_id = r.uid
      LEFT JOIN activity ON activity.user_id = r.uid
      WHERE r.status = 'approved' AND r.is_private = FALSE AND xp.total_xp > 0
        AND COALESCE(activity.questions, 0) >= $4
    )
    SELECT * FROM eligible ORDER BY place LIMIT $5`,
    [window.start?.toISOString() ?? null, window.end?.toISOString() ?? null, period === "alltime", rule.minimumQuestions, rule.prizes.length, seasonId, window.start?.toISOString().slice(0, 10) ?? null, window.end?.toISOString().slice(0, 10) ?? null],
  )
  const winners = rows.map(row => ({
    uid: row.uid, name: row.name, score: Number(row.total_xp), place: Number(row.place),
    npAmount: rule.prizes[Number(row.place) - 1] ?? 0,
  })).filter(winner => winner.npAmount > 0)
  const { rows: [counts] } = await client.query<{ count: number }>(
    "SELECT COUNT(*)::int AS count FROM mednexus_registered_users WHERE status = 'approved' AND is_private = FALSE",
  )
  const { rowCount } = await client.query(
    "SELECT 1 FROM mednexus_economy_reward_runs WHERE reward_type = $1 AND period_key = $2 LIMIT 1",
    [period, key],
  )
  const eligibleCount = rows[0]?.eligible_count ?? 0
  const totalNP = winners.reduce((sum, winner) => sum + winner.npAmount, 0)
  const fingerprint = createHash("sha256").update(JSON.stringify({ period, key, rule, winners, eligibleCount })).digest("hex")
  return { winners, eligibleCount, excludedCount: Math.max(0, counts.count - eligibleCount), totalNP, alreadyFinalized: Boolean(rowCount), fingerprint }
}

export async function awardRankingRewards(client: PoolClient, seasonId: string, period: RankingRewardPeriod, key: string, preview: Awaited<ReturnType<typeof previewRankingRewards>>, administrator: string) {
  const config = await getActiveEconomyConfig(client)
  const runId = randomUUID()
  await client.query(`INSERT INTO mednexus_economy_reward_runs
    (id, season_id, reward_type, period_key, config_version, eligible_count, excluded_count, total_np, executed_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [runId, seasonId, period, key, config.version, preview.eligibleCount, preview.excludedCount, preview.totalNP, administrator])
  for (const winner of preview.winners) {
    await applyNPCredits(client, winner.uid, [{
      source: "leaderboard_reward", sourceId: `${period}:${key}:place:${winner.place}`,
      amount: winner.npAmount, countsTowardClinicalRank: false, ceilingPolicy: "exempt",
      metadata: { seasonId, period, periodKey: key, place: winner.place, xp: winner.score },
    }])
    await client.query(`INSERT INTO mednexus_economy_reward_recipients (run_id,user_id,place,score,np_amount)
      VALUES ($1,$2,$3,$4,$5)`, [runId, winner.uid, winner.place, winner.score, winner.npAmount])
    await client.query(`INSERT INTO mednexus_user_notifications(id,user_id,type,message,action_url,action_label)
      VALUES ($1,$2,'leaderboard',$3,'/?hub=rankings','View rankings') ON CONFLICT DO NOTHING`,
      [`ranking-winner-${period}-${key}-${winner.uid}`, winner.uid,
        `${rankingRewardLabels[period]} ranking rewards finalized. You placed #${winner.place} and earned ${winner.npAmount} NP.`])
  }
}
