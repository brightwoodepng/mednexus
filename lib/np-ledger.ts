import type { PoolClient } from "pg"
import { TODAY_DATE } from "@/lib/economy"
import { getActiveEconomyConfig } from "@/lib/economy-runtime-config"
import { getActiveSeason, provisionActiveSeasonWallet } from "@/lib/economy-seasons"

export interface NPCredit {
  source: string
  sourceId: string
  amount: number
  metadata?: Record<string, unknown>
  /** Rank-up rewards increase lifetime earnings, but must not recursively earn another rank. */
  countsTowardClinicalRank?: boolean
  /** Labels repeatable MCQ credits for historical reporting. */
  ceilingPolicy?: "repeatable_mcq" | "exempt"
}

export interface NPCreditResult {
  credited: number
  newBalance: number
  lifetimeEarned: number
  rankPoints: number
  rankBonus: number
  rankBreakdown: { label: string; amount: number }[]
  suppressed: number
  dailyCeiling: number | null
  dailyRepeatableCredited: number
}

const REPEATABLE_MCQ_SOURCES = new Set([
  "trial_tutor_question", "trial_tutor_streak", "trial_tutor_completion",
  "exam_reward", "question_reward", "game_completion", "game_achievement",
  "multiplayer_reward", "first_multiplayer_win", "bounty", "weekly_goal",
  "multiplayer_question", "group_study_question", "group_study_completion", "group_study_accuracy",
])

function isRepeatable(credit: NPCredit) {
  return credit.ceilingPolicy === "repeatable_mcq"
    || (credit.ceilingPolicy !== "exempt" && REPEATABLE_MCQ_SOURCES.has(credit.source))
}

/**
 * Applies one or more positive NP credits exactly once.
 *
 * The caller owns the transaction. A unique source/sourceId pair is the
 * idempotency boundary, so retries can safely call this helper again.
 */
export async function applyNPCredits(
  client: PoolClient,
  userId: string,
  credits: NPCredit[],
): Promise<NPCreditResult> {
  const runtime = await getActiveEconomyConfig(client)
  const inserted: NPCredit[] = []
  // Credits are an authenticated/controlled operation, so this is the safe
  // fallback for approved accounts missed by a cutover or approval hook.
  const { season } = await provisionActiveSeasonWallet(client, userId, "wallet-credit-fallback-v1")
  const economyDate = TODAY_DATE()
  let dailyRepeatableCredited = 0
  const suppressed = 0

  for (const credit of credits) {
    const requestedAmount = Math.max(0, Math.floor(credit.amount))
    if (!requestedAmount) continue
    const repeatable = isRepeatable(credit)
    const amount = requestedAmount
    const result = await client.query(
      `INSERT INTO mednexus_np_transactions
         (id, user_id, season_id, source, source_id, amount, metadata, config_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
       ON CONFLICT (user_id, source, source_id) DO NOTHING
       RETURNING id`,
      [
        `np-${crypto.randomUUID()}`,
        userId,
        season.id,
        credit.source,
        credit.sourceId,
        amount,
        JSON.stringify({
          ...credit.metadata,
          economyVersion: season.economyVersion,
          seasonId: season.id,
          economyDate,
          ceilingPolicy: repeatable ? "repeatable_mcq" : "exempt",
          requestedAmount,
          suppressedAmount: 0,
        }),
        runtime.version,
      ],
    )
    if (result.rowCount) {
      inserted.push({ ...credit, amount })
      if (repeatable) dailyRepeatableCredited += amount
      }
  }

  const balanceCredit = inserted.reduce((sum, credit) => sum + credit.amount, 0)
  const rankCredit = inserted
    .filter((credit) => credit.countsTowardClinicalRank !== false)
    .reduce((sum, credit) => sum + credit.amount, 0)

  const walletResult = await client.query(
    `INSERT INTO mednexus_season_wallets
       (user_id, season_id, balance, rank_points, lifetime_earned, updated_at)
     VALUES ($1, $4, $2, $3, $2, NOW())
     ON CONFLICT (season_id, user_id) DO UPDATE
       SET balance = mednexus_season_wallets.balance + $2,
           rank_points = mednexus_season_wallets.rank_points + $3,
           lifetime_earned = mednexus_season_wallets.lifetime_earned + $2,
           updated_at = NOW()
     RETURNING balance, rank_points, lifetime_earned,
       rank_points - $3 AS old_rank_points`,
    [userId, balanceCredit, rankCredit, season.id],
  )

  let newBalance = Number(walletResult.rows[0]?.balance ?? 0)
  let lifetimeEarned = Number(walletResult.rows[0]?.lifetime_earned ?? 0)
  const rankPoints = Number(walletResult.rows[0]?.rank_points ?? 0)
  // Clinical progression is lifetime-XP based. NP credits must never create a
  // rank or recursively mint a rank reward.
  const rankBonus = 0
  const rankBreakdown: { label: string; amount: number }[] = []

  return {
    credited: balanceCredit + rankBonus,
    newBalance,
    lifetimeEarned,
    rankPoints,
    rankBonus,
    rankBreakdown,
    suppressed,
    dailyCeiling: null,
    dailyRepeatableCredited,
  }
}

export async function recordDailyActivity(
  client: PoolClient,
  userId: string,
  questionsAnswered: number,
  correctAnswers: number,
) {
  if (questionsAnswered <= 0) return
  const season = await getActiveSeason(client)
  await client.query(
    `INSERT INTO mednexus_daily_activity
       (user_id, season_id, activity_date, questions_answered, correct_answers)
     VALUES ($1, $5, $2, $3, $4)
     ON CONFLICT (season_id, user_id, activity_date) DO UPDATE
       SET questions_answered = mednexus_daily_activity.questions_answered + EXCLUDED.questions_answered,
           correct_answers = mednexus_daily_activity.correct_answers + EXCLUDED.correct_answers`,
    [
      userId,
      TODAY_DATE(),
      Math.max(0, Math.floor(questionsAnswered)),
      Math.max(0, Math.floor(correctAnswers)),
      season.id,
    ],
  )
}

export async function completionBonusAvailable(
  client: PoolClient,
  userId: string,
  seasonId: string,
) {
  // Serialize the first-completion check inside the caller's transaction.
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtext($1))",
    [`mednexus:game-completion:${userId}`],
  )
  const result = await client.query(
    `SELECT COUNT(*)::int AS count
     FROM mednexus_np_transactions
     WHERE user_id = $1 AND season_id = $2
       AND source = 'game_completion'
       AND created_at >= date_trunc('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
    [userId, seasonId],
  )
  return Number(result.rows[0]?.count ?? 0) === 0
}
