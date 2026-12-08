import { NextRequest, NextResponse } from "next/server"
import pool from "@/lib/db"
import { academicAccessEnabled, learnerAcademicLevel, mcqAcademicAccess } from "@/lib/content-academic-levels"
import { getActiveEconomyConfig } from "@/lib/economy-runtime-config"
import { getActiveSeason } from "@/lib/economy-seasons"
import { applyNPCredits } from "@/lib/np-ledger"
import { requireRegisteredUser, unauthorized } from "@/lib/request-auth"
import { parseReviewSession } from "@/lib/review-session"
import { applyXPCredits } from "@/lib/xp-ledger"

export async function POST(req: NextRequest) {
  const auth = await requireRegisteredUser(req)
  if (!auth) return unauthorized()
  const body = await req.json().catch(() => null)
  if (typeof body?.rewardId !== "string" || body.rewardId.length > 80) return NextResponse.json({ error: "Invalid review" }, { status: 400 })
  const config = await getActiveEconomyConfig(pool)
  const np = config.npConfig.reviewCompletionNP ?? 0
  const xp = config.xpConfig.reviewCompletionXP
  if (!np && !xp) return NextResponse.json({ np: 0, xp: 0 })

  const level = academicAccessEnabled() ? await learnerAcademicLevel(auth) : null
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    const { rows: [row] } = await client.query(
      "SELECT data->'savedReviewSession' AS review FROM mednexus_progress WHERE uid=$1 FOR UPDATE", [auth.uid],
    )
    const review = parseReviewSession(JSON.stringify(row?.review ?? null), auth.uid)
    if (!review || review.rewardId !== body.rewardId || review.currentIndex !== review.questionIds.length - 1 || !review.viewedIds.includes(review.questionIds.at(-1)!)) {
      await client.query("ROLLBACK")
      return NextResponse.json({ error: "Save the completed review before claiming points." }, { status: 409 })
    }

    const { rows: [coverage] } = await client.query<{ count: number }>(`
      SELECT COUNT(DISTINCT item.value->>'id')::int AS count
      FROM mednexus_questions bank
      CROSS JOIN LATERAL jsonb_array_elements(bank.data) AS item(value)
      WHERE bank.id=1 AND item.value->>'id'=ANY($1::text[])
        AND COALESCE(NULLIF(item.value->>'status',''), 'live') = 'live'
        AND COALESCE(NULLIF(item.value->>'moduleStatus',''), 'live') = 'live'
        AND ${mcqAcademicAccess('item.value', '$2')}`, [review.viewedIds, level])
    if (coverage?.count !== review.viewedIds.length) {
      await client.query("ROLLBACK")
      return NextResponse.json({ error: "Some reviewed questions are unavailable." }, { status: 409 })
    }

    const season = await getActiveSeason(client, true)
    const sourceId = `review:${review.rewardId}`
    const npAward = np ? await applyNPCredits(client, auth.uid, [{
      source: "review_completion", sourceId, amount: np, metadata: { mode: "review" },
    }]) : null
    const xpAward = xp ? await applyXPCredits(client, auth.uid, [{
      source: "completion", sourceId, amount: xp, seasonId: season.id, metadata: { mode: "review" },
    }]) : null
    await client.query("COMMIT")
    return NextResponse.json({ np: npAward?.credited ?? 0, xp: xpAward?.credited ?? 0 })
  } catch (error) {
    await client.query("ROLLBACK")
    console.error("[review reward]", error)
    return NextResponse.json({ error: "Review reward unavailable" }, { status: 503 })
  } finally { client.release() }
}
