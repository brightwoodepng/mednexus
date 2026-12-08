import { hasRepeatReduction } from "@/lib/repeat-rewards"
import { NextRequest, NextResponse } from "next/server"
import pool from "@/lib/db"
import { requireRegisteredUser, unauthorized } from "@/lib/request-auth"
import { getActiveEconomyConfig } from "@/lib/economy-runtime-config"
import type { TrialRewardBudget } from "@/lib/trial-reward-feedback"

export async function GET(req: NextRequest) {
  const auth = await requireRegisteredUser(req)
  if (!auth) return unauthorized()
  const sessionId = req.nextUrl.searchParams.get("sessionId")
  if (!sessionId || sessionId.length > 80) return NextResponse.json({ error: "Invalid session" }, { status: 400 })
  try {
    const session = await pool.query(
      "SELECT 1 FROM mednexus_exam_sessions WHERE id=$1 AND user_id=$2 AND mode='trial' AND status='active'",
      [sessionId, auth.uid],
    )
    if (!session.rowCount) return NextResponse.json({ error: "Scoring session unavailable" }, { status: 404 })
    const { npConfig, xpConfig } = await getActiveEconomyConfig(pool)
    const trial = npConfig.questionRewards.trialTutor
    const repeatRule = npConfig.repeatReward
    const repeats = hasRepeatReduction(repeatRule) ? (await pool.query<{ counts: Record<string, number> }>(
      `SELECT COALESCE(jsonb_object_agg(prior.question_id, prior.correct_count), '{}') AS counts
       FROM (
         SELECT p.question_id, SUM(p.correct_count)::int AS correct_count
         FROM mednexus_user_question_progress p
         JOIN mednexus_exam_sessions s ON s.id=$1 AND s.user_id=$2 AND s.season_id=p.season_id
         WHERE p.user_id=$2 AND s.question_ids ? p.question_id
         GROUP BY p.question_id
       ) prior`, [sessionId, auth.uid],
    )).rows[0]?.counts : undefined
    return NextResponse.json({
      enabled: npConfig.enabledEarningModes.mcq_trial_tutor,
      repeatRule,
      repeats,
      correctNP: trial.correct,
      incorrectNP: npConfig.trialIncorrectNP ?? 0,
      streakNP: trial.streakThresholds,
      xp: xpConfig.trial,
    } satisfies TrialRewardBudget, { headers: { "Cache-Control": "private, no-store" } })
  } catch (error) {
    console.error("[trial feedback]", error)
    return NextResponse.json({ error: "Reward feedback unavailable" }, { status: 503 })
  }
}
