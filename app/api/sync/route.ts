import { NextRequest, NextResponse } from "next/server"
import { requireRegisteredUser, unauthorized } from "@/lib/request-auth"
import { parseReviewSession } from "@/lib/review-session"
import { parseQuizSession } from "@/lib/quiz-session"
import { triggerProgressionNotifications } from "@/lib/progression-notifications"

const HISTORY_LIMIT = 200
const EXAM_LIMIT = 100
const PATCH_FIELDS = new Set([
  "flaggedQuestionIds", "streak", "lastStudyDate", "notificationsLastRead",
  "mutedNotificationTypes", "favoriteModules", "srsData", "savedQuizSession", "savedReviewSession",
])

type SyncBody = {
  mutationId?: string
  name?: string
  baseVersion?: number
  patch?: Record<string, unknown>
  increments?: { totalAnswered?: number; totalCorrect?: number }
  events?: { history?: Array<Record<string, unknown>>; examScores?: Array<Record<string, unknown>> }
  deleteHistory?: { mode: "trial" | "exam"; questionIds: string[] }
}

async function getPgPool() {
  if (!process.env.DATABASE_URL && !process.env.POSTGRES_URL) return null
  try { return (await import("@/lib/db")).default } catch { return null }
}

async function getFirestore() {
  try { return (await import("@/lib/firebase-admin")).getAdminDb() } catch { return null }
}

function jsonWithSize(payload: unknown, context: string, status = 200) {
  const serialized = JSON.stringify(payload)
  console.info(`[sync ${context}] response_bytes=${Buffer.byteLength(serialized)}`)
  return new NextResponse(serialized, { status, headers: { "content-type": "application/json", "cache-control": "private, no-store" } })
}

function cleanPatch(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value).filter(([key]) => PATCH_FIELDS.has(key)))
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireRegisteredUser(req)
    if (!auth) return unauthorized()
    const { uid } = auth
    const pool = await getPgPool()
    if (pool) {
      // Keep the common unchanged check metadata-only. Selecting `data` here
      // would still transfer the complete progress JSON from Postgres even
      // though the response contains no progress payload.
      const versionRes = await pool.query(
        `SELECT users.name, COALESCE(progress.version, 0)::int AS version
           FROM mednexus_users users
           LEFT JOIN mednexus_progress progress ON progress.uid = users.uid
          WHERE users.uid = $1`,
        [uid],
      )
      if (!versionRes.rows.length) return jsonWithSize({ error: "Not found" }, "GET", 404)
      const version = Number(versionRes.rows[0].version)
      const versionParam = req.nextUrl.searchParams.get("version")
      const knownVersion = versionParam === null ? NaN : Number(versionParam)
      if (Number.isSafeInteger(knownVersion) && knownVersion >= 0 && knownVersion === version) {
        return jsonWithSize({ uid, name: versionRes.rows[0].name, version, unchanged: true }, "GET")
      }
      const [progressRes, historyRes, examRes] = await Promise.all([
        pool.query(`SELECT data, (
          SELECT jsonb_build_object('answered', COUNT(*), 'correct',
            COUNT(*) FILTER (WHERE payload->>'isCorrect' = 'true'))
          FROM mednexus_progress_history WHERE uid = $1 AND mode = 'trial'
            AND payload->>'selectedOption' IS NOT NULL
        ) AS trial_stats FROM mednexus_progress WHERE uid = $1`, [uid]),
        pool.query("SELECT payload FROM mednexus_progress_history WHERE uid = $1 ORDER BY occurred_at DESC, event_id DESC LIMIT $2", [uid, HISTORY_LIMIT]),
        pool.query("SELECT payload FROM mednexus_progress_exam_scores WHERE uid = $1 ORDER BY occurred_at DESC, event_id DESC LIMIT $2", [uid, EXAM_LIMIT]),
      ])
      return jsonWithSize({ uid, name: versionRes.rows[0].name, version, progress: {
        ...(progressRes.rows[0]?.data ?? {}), trialStats: progressRes.rows[0]?.trial_stats, history: historyRes.rows.map((row) => row.payload), examScores: examRes.rows.map((row) => row.payload),
      }, limits: { history: HISTORY_LIMIT, examScores: EXAM_LIMIT } }, "GET")
    }

    const db = await getFirestore()
    if (db) {
      const ref = db.collection("users").doc(uid)
      const snap = await ref.get()
      if (!snap.exists) return jsonWithSize({ error: "Not found" }, "GET", 404)
      const data = snap.data()!
      const version = Number(data.progressVersion ?? 0)
      const versionParam = req.nextUrl.searchParams.get("version")
      const knownVersion = versionParam === null ? NaN : Number(versionParam)
      if (Number.isSafeInteger(knownVersion) && knownVersion >= 0 && knownVersion === version) {
        return jsonWithSize({ uid, name: data.name ?? "Clinician", version, unchanged: true }, "GET")
      }
      const [history, exams] = await Promise.all([
        ref.collection("progressHistory").orderBy("occurredAt", "desc").limit(HISTORY_LIMIT).get(),
        ref.collection("progressExamScores").orderBy("occurredAt", "desc").limit(EXAM_LIMIT).get(),
      ])
      return jsonWithSize({ uid, name: data.name ?? "Clinician", version, progress: {
        ...(data.progressSummary ?? data.progress ?? {}), history: history.docs.map((doc) => doc.data().payload),
        examScores: exams.docs.map((doc) => doc.data().payload),
      }, limits: { history: HISTORY_LIMIT, examScores: EXAM_LIMIT } }, "GET")
    }
    return jsonWithSize({ error: "No database configured" }, "GET", 503)
  } catch (err) {
    console.error("[sync GET]", err)
    return jsonWithSize({ error: "Server error" }, "GET", 500)
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireRegisteredUser(req)
    if (!auth) return unauthorized()
    const raw = await req.text()
    console.info(`[sync POST] request_bytes=${Buffer.byteLength(raw)}`)
    let body: SyncBody
    try { body = JSON.parse(raw) } catch { return jsonWithSize({ error: "Invalid JSON" }, "POST", 400) }
    const { uid } = auth
    const baseVersion = Number(body.baseVersion)
    if (!Number.isSafeInteger(baseVersion) || baseVersion < 0) return jsonWithSize({ error: "baseVersion is required" }, "POST", 400)
    const patch = cleanPatch(body.patch)
    const mutationId = body.mutationId
    if (mutationId !== undefined && (typeof mutationId !== "string" || !mutationId || mutationId.length > 128)) return jsonWithSize({ error: "Invalid mutation ID" }, "POST", 400)
    if ("savedQuizSession" in patch && patch.savedQuizSession !== null) {
      const session = parseQuizSession(JSON.stringify(patch.savedQuizSession), uid)
      if (!session || session.questionIds.length > 5000) return jsonWithSize({ error: "Invalid quiz session" }, "POST", 400)
      patch.savedQuizSession = session
    }
    if ("savedReviewSession" in patch && patch.savedReviewSession !== null) {
      const session = parseReviewSession(JSON.stringify(patch.savedReviewSession), uid)
      if (!session) return jsonWithSize({ error: "Invalid review session" }, "POST", 400)
      patch.savedReviewSession = session
    }
    const answeredDelta = Number(body.increments?.totalAnswered ?? 0)
    const correctDelta = Number(body.increments?.totalCorrect ?? 0)
    if (![answeredDelta, correctDelta].every(Number.isSafeInteger)) return jsonWithSize({ error: "Invalid increments" }, "POST", 400)
    const history = Array.isArray(body.events?.history) ? body.events!.history! : []
    const exams = Array.isArray(body.events?.examScores) ? body.events!.examScores! : []
    if (history.length > 500 || exams.length > 100) return jsonWithSize({ error: "Too many events" }, "POST", 413)

    const pool = await getPgPool()
    if (pool) {
      const client = await pool.connect()
      try {
        await client.query("BEGIN")
        await client.query("INSERT INTO mednexus_users (uid, name) VALUES ($1, $2) ON CONFLICT (uid) DO UPDATE SET name = EXCLUDED.name", [uid, body.name ?? "Clinician"])
        await client.query("INSERT INTO mednexus_progress (uid) VALUES ($1) ON CONFLICT (uid) DO NOTHING", [uid])
        const previous = await client.query<{ version: number; acknowledged: boolean }>(
          `SELECT version, COALESCE((data->'_syncMutationIds') ? $2::text, FALSE) AS acknowledged
             FROM mednexus_progress WHERE uid = $1 FOR UPDATE`,
          [uid, mutationId ?? null],
        )
        if (previous.rows[0]?.acknowledged) {
          await client.query("ROLLBACK")
          return jsonWithSize({ success: true, version: Number(previous.rows[0].version) }, "POST")
        }
        const updated = await client.query(
          `UPDATE mednexus_progress SET data = data || $3::jsonb || jsonb_build_object(
             'totalAnswered', COALESCE((data->>'totalAnswered')::int, 0) + $4::int,
             'totalCorrect', COALESCE((data->>'totalCorrect')::int, 0) + $5::int)
             || CASE WHEN $6::text IS NULL THEN '{}'::jsonb ELSE jsonb_build_object(
               '_syncMutationIds', jsonb_path_query_array(
                 (CASE WHEN jsonb_typeof(data->'_syncMutationIds') = 'array'
                   THEN data->'_syncMutationIds' ELSE '[]'::jsonb END) || jsonb_build_array($6::text),
                 '$[last - 2047 to last]'
               )
             ) END,
             version = version + 1, updated_at = NOW()
           WHERE uid = $1 AND version = $2
           RETURNING version, data->'history' AS history, data->'streak' AS streak`,
          [uid, baseVersion, JSON.stringify(patch), answeredDelta, correctDelta, mutationId ?? null],
        )
        if (!updated.rows.length) {
          await client.query("ROLLBACK")
          return jsonWithSize({ error: "Version conflict", version: Number(previous.rows[0]?.version ?? 0) }, "POST", 409)
        }
        for (const event of history) await client.query(
          "INSERT INTO mednexus_progress_history (uid, event_id, occurred_at, mode, question_id, payload) VALUES ($1,$2,to_timestamp($3 / 1000.0),$4,$5,$6::jsonb) ON CONFLICT DO NOTHING",
          [uid, String(event.id ?? `${event.questionId}:${event.timestamp}`), Number(event.timestamp ?? Date.now()), event.mode ?? "trial", event.questionId ?? "", JSON.stringify(event)],
        )
        for (const event of exams) await client.query(
          "INSERT INTO mednexus_progress_exam_scores (uid, event_id, occurred_at, payload) VALUES ($1,$2,$3::timestamptz,$4::jsonb) ON CONFLICT DO NOTHING",
          [uid, String(event.id), event.date ?? new Date().toISOString(), JSON.stringify(event)],
        )
        if (body.deleteHistory) await client.query(
          "DELETE FROM mednexus_progress_history WHERE uid=$1 AND mode=$2 AND question_id = ANY($3::text[])",
          [uid, body.deleteHistory.mode, body.deleteHistory.questionIds],
        )
        await client.query("COMMIT")
        const saved = updated.rows[0]
        await triggerProgressionNotifications(uid, { history: saved.history, streak: saved.streak }, pool)
        return jsonWithSize({ success: true, version: Number(saved.version) }, "POST")
      } catch (error) { await client.query("ROLLBACK"); throw error } finally { client.release() }
    }

    const db = await getFirestore()
    if (db) {
      const { FieldValue } = await import("firebase-admin/firestore")
      const ref = db.collection("users").doc(uid)
      const result = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref)
        const currentVersion = snap.data()?.progressVersion ?? 0
        const summary = snap.data()?.progressSummary ?? snap.data()?.progress ?? {}
        const acknowledged: string[] = summary._syncMutationIds ?? []
        if (mutationId && acknowledged.includes(mutationId)) return { conflict: false, version: currentVersion, replayed: true }
        const durablePatch = mutationId ? { ...patch, _syncMutationIds: [...acknowledged, mutationId].slice(-2048) } : patch
        if (currentVersion !== baseVersion) return { conflict: true, version: currentVersion }
        tx.set(ref, { name: body.name ?? "Clinician", progressVersion: currentVersion + 1, progressSummary: {
          ...summary, ...durablePatch,
          totalAnswered: (summary.totalAnswered ?? 0) + answeredDelta,
          totalCorrect: (summary.totalCorrect ?? 0) + correctDelta,
        }, updatedAt: FieldValue.serverTimestamp() }, { merge: true })
        for (const event of history) tx.set(ref.collection("progressHistory").doc(String(event.id ?? `${event.questionId}:${event.timestamp}`)), {
          payload: event, mode: event.mode, questionId: event.questionId,
          occurredAt: new Date(Number(event.timestamp ?? Date.now())),
        })
        for (const event of exams) tx.set(ref.collection("progressExamScores").doc(String(event.id)), { payload: event, occurredAt: new Date(String(event.date ?? new Date().toISOString())) })
        return { conflict: false, version: currentVersion + 1 }
      })
      if (result.conflict) return jsonWithSize({ error: "Version conflict", version: result.version }, "POST", 409)
      if (!("replayed" in result && result.replayed) && body.deleteHistory?.questionIds.length) {
        for (let start = 0; start < body.deleteHistory.questionIds.length; start += 30) {
          const ids = body.deleteHistory.questionIds.slice(start, start + 30)
          const snapshots = await ref.collection("progressHistory")
            .where("mode", "==", body.deleteHistory.mode).where("questionId", "in", ids).get()
          const batch = db.batch()
          snapshots.docs.forEach((doc) => batch.delete(doc.ref))
          await batch.commit()
        }
      }
      return jsonWithSize({ success: true, version: result.version }, "POST")
    }
    return jsonWithSize({ error: "No database configured" }, "POST", 503)
  } catch (err) {
    console.error("[sync POST]", err)
    return jsonWithSize({ error: "Server error" }, "POST", 500)
  }
}

