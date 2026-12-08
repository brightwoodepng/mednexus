import { NextRequest, NextResponse } from "next/server"
import pool from "@/lib/db"
import { requireRegisteredUser, unauthorized } from "@/lib/request-auth"
import { getActiveEconomyConfig } from "@/lib/economy-runtime-config"
import { TODAY_DATE } from "@/lib/economy"
import type { TrialRewardBudget } from "@/lib/trial-reward-feedback"

export async function GET(req: NextRequest) {
  const auth = await requireRegisteredUser(req)
  if (!auth) return unauthorized()
  const sessionId = req.nextUrl.searchParams.get("sessionId")
  if (!sessionId || sessionId.length > 80) return NextResponse.json({ error: "Invalid session" }, { status: 400 })
  try {
    const { npConfig, xpConfig } = await getActiveEconomyConfig(pool)
    const date = TODAY_DATE()
    const windowDays = npConfig.antiFarming.disciplineWindowDays
    const { rows: [budget] } = await pool.query(`
      WITH session AS (
        SELECT season_id, question_ids, answer_key
        FROM mednexus_exam_sessions
        WHERE id=$2 AND user_id=$1 AND mode='trial' AND status='active'
      )
      SELECT
        (SELECT COALESCE(jsonb_object_agg(question_id, correct_count), '{}')
           FROM mednexus_user_question_progress p
          WHERE p.user_id=$1 AND p.season_id=session.season_id AND p.reward_scope='trial'
            AND session.question_ids ? p.question_id) AS repeats,
        (SELECT COALESCE(jsonb_object_agg(discipline, total), '{}') FROM (
          SELECT discipline, SUM(np_earned) AS total
          FROM mednexus_discipline_np_log
          WHERE user_id=$1 AND season_id=session.season_id
            AND earned_date BETWEEN (($3::date - ($4::int - 1)))::text AND $3::date::text
            AND discipline IN (SELECT item->>'discipline' FROM jsonb_array_elements(session.answer_key) AS item)
          GROUP BY discipline
        ) AS totals) AS discipline_totals,
        (SELECT COALESCE(SUM(amount) FILTER (WHERE source IN
            ('trial_tutor_question', 'trial_tutor_streak', 'trial_tutor_completion')), 0)
          FROM mednexus_np_transactions WHERE user_id=$1 AND season_id=session.season_id
            AND created_at >= $3::date AND created_at < $3::date + INTERVAL '1 day') AS trial_np,
        (SELECT COALESCE(SUM(amount), 0)
          FROM mednexus_np_transactions WHERE user_id=$1 AND season_id=session.season_id
            AND metadata->>'ceilingPolicy'='repeatable_mcq'
            AND created_at >= $3::date AND created_at < $3::date + INTERVAL '1 day') AS repeatable_np,
        xp.competitive, xp.incorrect
      FROM session CROSS JOIN LATERAL (
        SELECT COALESCE(SUM(amount) FILTER (WHERE competitive), 0) AS competitive,
               COALESCE(SUM(amount) FILTER (WHERE metadata->>'category'='incorrect_attempt'), 0) AS incorrect
        FROM mednexus_xp_transactions WHERE user_id=$1
          AND created_at >= $3::date AND created_at < $3::date + INTERVAL '1 day'
      ) AS xp
    `, [auth.uid, sessionId, date, windowDays])
    if (!budget) return NextResponse.json({ error: "Scoring session unavailable" }, { status: 404 })
    const trial = npConfig.questionRewards.trialTutor
    const enabled = npConfig.enabledEarningModes.mcq_trial_tutor
    return NextResponse.json({
      date,
      remainingNP: enabled ? Math.max(0, Math.min(trial.dailyCap - Number(budget.trial_np), npConfig.repeatableDailyCeiling - Number(budget.repeatable_np))) : 0,
      remainingXP: enabled ? Math.max(0, xpConfig.dailyCompetitiveCap - Number(budget.competitive)) : 0,
      remainingIncorrectXP: Math.max(0, xpConfig.dailyIncorrectCap - Number(budget.incorrect)),
      correctNP: trial.correct,
      streakNP: trial.streakThresholds,
      repeatMultipliers: npConfig.antiFarming.repeatRewardMultipliers,
      disciplineLimit: npConfig.antiFarming.disciplineNPWindowLimit,
      repeats: budget.repeats,
      disciplineTotals: budget.discipline_totals,
      xp: xpConfig.trial,
    } satisfies TrialRewardBudget, { headers: { "Cache-Control": "private, no-store" } })
  } catch (error) {
    console.error("[trial feedback]", error)
    return NextResponse.json({ error: "Reward feedback unavailable" }, { status: 503 })
  }
}
