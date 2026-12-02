import { academicAccessEnabled, learnerAcademicLevel, mcqAcademicAccess } from "@/lib/content-academic-levels"
import { NextResponse } from "next/server"
import pool, { ensureGroupStudySchema } from "@/lib/db"
import {
  GROUP_STUDY_RECONNECT_MINUTES,
  groupStudyNavigationModeToStorage,
  isGroupStudyNavigationMode,
  isGroupStudyTimer,
  type GroupStudyQuestionSnapshot,
} from "@/lib/group-study"
import { requireAuthenticatedUser } from "@/lib/request-auth"
import type { Question } from "@/lib/types"
import { theoryGroupOptions, theoryGroupQuestions, theoryGroupSchemaReady } from "@/lib/theory-group-study-server"
import { isTheoryDiscussionTimer, theoryGroupSnapshot } from "@/lib/theory-group-study"

const fail = (message: string, status = 400, code = "INVALID_REQUEST") =>
  NextResponse.json({ error: message, code }, { status })

function snapshot(question: Question): GroupStudyQuestionSnapshot {
  if (question.correctAnswer === null) throw new Error("Question has no answer key")
  return {
    id: question.id,
    module: question.module ?? null,
    subject: question.subject,
    vignette: question.vignette,
    questionType: question.questionType,
    contextContent: question.contextContent,
    options: question.options,
    media: question.media,
    mediaBase64: question.mediaBase64,
    multiple: Array.isArray(question.correctAnswer),
    correctAnswer: question.correctAnswer,
    explanation: question.explanation,
  }
}

// Keep eligibility aligned with isSupportedSoloQuestion. The bank's large
// question bodies stay in Postgres until a room actually selects them.
function eligibleMcqs() {
  return `SELECT q.value AS question,
         COALESCE(NULLIF(parts.module, ''), parts.discipline) AS module_id,
         parts.discipline
    FROM mednexus_questions bank
    CROSS JOIN LATERAL jsonb_array_elements(bank.data) q(value)
    CROSS JOIN LATERAL (
      SELECT regexp_replace(q.value->>'module', '^[[:space:]]+|[[:space:]]+$', '', 'g') AS module,
             regexp_replace(q.value->>'subject', '^[[:space:]]+|[[:space:]]+$', '', 'g') AS discipline,
             CASE jsonb_typeof(q.value->'correctAnswer')
               WHEN 'string' THEN q.value->'correctAnswer'
               WHEN 'array' THEN CASE WHEN jsonb_array_length(q.value->'correctAnswer') = 1
                 THEN q.value->'correctAnswer'->0 END
             END AS answer,
             CASE WHEN jsonb_typeof(q.value->'options') = 'array' THEN q.value->'options'
               ELSE '[]'::jsonb END AS options
    ) parts
    WHERE bank.id = 1 AND ${mcqAcademicAccess("q.value", "$1")}
      AND COALESCE(NULLIF(q.value->>'status', ''), 'live') = 'live'
      AND COALESCE(NULLIF(q.value->>'moduleStatus', ''), 'live') = 'live'
      AND COALESCE(NULLIF(q.value->>'questionType', ''), 'STANDARD_MCQ') = 'STANDARD_MCQ'
      AND jsonb_typeof(parts.answer) = 'string'
      AND jsonb_array_length(parts.options) >= 2
      AND EXISTS (SELECT 1 FROM jsonb_array_elements(parts.options) AS option(value)
                  WHERE option.value->'id' = parts.answer)`
}

export async function GET(req: Request) {
  const auth = await requireAuthenticatedUser(req)
  if (!auth) return fail("Sign in or continue as a guest to use Group Study", 401, "AUTHENTICATION_REQUIRED")
  try {
    const academicLevel = academicAccessEnabled() ? await learnerAcademicLevel(auth) : null
    if (new URL(req.url).searchParams.get("studyType") === "theory") {
      return NextResponse.json({ canCreate: true, theoryOptions: await theoryGroupOptions(academicLevel) })
    }
    const { rows } = await pool.query<{ module_id: string; discipline: string; count: number }>(
      `SELECT module_id, discipline, COUNT(*)::int AS count
       FROM (${eligibleMcqs()}) eligible GROUP BY module_id, discipline`,
      [academicLevel],
    )
    const modules = new Map<string, Map<string, number>>()
    for (const { module_id, discipline, count } of rows) {
      const disciplines = modules.get(module_id) ?? new Map<string, number>()
      disciplines.set(discipline, count)
      modules.set(module_id, disciplines)
    }
    return NextResponse.json({ canCreate: true, modules: [...modules.entries()].map(([id, disciplines]) => ({
      id,
      total: [...disciplines.values()].reduce((sum, count) => sum + count, 0),
      disciplines: [...disciplines.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    })).sort((a, b) => a.id.localeCompare(b.id)) })
  } catch (error) {
    console.error("[group-study GET]", error)
    return fail("Unable to load Group Study options", 500, "SERVER_ERROR")
  }
}

export async function POST(req: Request) {
  const auth = await requireAuthenticatedUser(req)
  if (!auth) return fail("Sign in or continue as a guest to create Group Study", 401, "AUTHENTICATION_REQUIRED")
  try {
    const academicLevel = academicAccessEnabled() ? await learnerAcademicLevel(auth) : null
    await ensureGroupStudySchema()
    const body = await req.json() as { studyType?: unknown; setId?: unknown; moduleId?: unknown; discipline?: unknown; questionCount?: unknown; timerSeconds?: unknown; navigationMode?: unknown }
    const studyType = body.studyType ?? "mcq"
    if (studyType !== "mcq" && studyType !== "theory") return fail("Choose MCQ or Theory")
    const theory = studyType === "theory"
    if (theory && !await theoryGroupSchemaReady()) return fail("Theory Group Study is awaiting its database update. Existing MCQ rooms are available.", 503, "THEORY_SCHEMA_REQUIRED")
    if (theory && (typeof body.setId !== "string" || !body.setId)) return fail("Choose a theory set")
    const theoryQuestions = theory ? await theoryGroupQuestions(body.setId as string, academicLevel) : []
    const moduleId = theory ? theoryQuestions[0]?.moduleName ?? theoryQuestions[0]?.collectionTitle ?? "Theory" : typeof body.moduleId === "string" ? body.moduleId.trim() : ""
    const discipline = theory ? theoryQuestions[0]?.disciplineName ?? "" : typeof body.discipline === "string" ? body.discipline.trim() : ""
    const questionCount = Number(body.questionCount)
    const timerSeconds = body.timerSeconds === undefined ? null : body.timerSeconds
    const navigationMode = body.navigationMode ?? "host_paced"
    if (!moduleId || !Number.isInteger(questionCount) || questionCount < 1) return fail("A valid module and question count are required")
    if (theory ? !isTheoryDiscussionTimer(timerSeconds) : !isGroupStudyTimer(timerSeconds)) return fail("Choose a valid timer duration")
    if (!isGroupStudyNavigationMode(navigationMode)) return fail("Choose a valid navigation mode")
    if (theory && navigationMode === "answer_ahead") return fail("Theory rooms do not use answer-ahead mode")

    let selected = theoryQuestions.slice(0, questionCount).map(theoryGroupSnapshot)
    if (theory && !theoryQuestions.length) return fail("No eligible questions are available for this selection", 422, "INSUFFICIENT_QUESTIONS")
    if (theory && questionCount > theoryQuestions.length) return fail(`Only ${theoryQuestions.length} eligible questions are available for this selection`, 422, "INSUFFICIENT_QUESTIONS")
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      const disciplineScope = theory ? `theory:${body.setId}` : discipline || ""
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`mednexus:group-study-rotation:${auth.uid}:${moduleId}:${disciplineScope}`])
      if (!theory) {
        const { rows } = await client.query<{ available: number; question: Question | null }>(
          `WITH eligible AS MATERIALIZED (
             SELECT question FROM (${eligibleMcqs()}) bank
             WHERE module_id = $2 AND ($3 = '' OR discipline = $3)
           ), totals AS (
             SELECT COUNT(*)::int AS available FROM eligible
           )
           SELECT totals.available, selected.question
           FROM totals LEFT JOIN LATERAL (
             SELECT e.question, h.last_selected_at,
                    CASE WHEN h.last_selected_at IS NULL THEN random() END AS shuffle
             FROM eligible e
             LEFT JOIN mednexus_group_study_question_history h
               ON h.user_id = $5 AND h.module_id = $2 AND h.discipline_scope = $3
                 AND h.question_id = e.question->>'id'
             ORDER BY h.last_selected_at NULLS FIRST, shuffle, e.question->>'id'
             LIMIT (CASE WHEN $4::numeric <= totals.available THEN $4::numeric::bigint ELSE 0 END)
           ) selected ON TRUE
           ORDER BY selected.last_selected_at NULLS FIRST, selected.shuffle, selected.question->>'id'`,
          [academicLevel, moduleId, discipline, questionCount, auth.isGuest ? null : auth.uid],
        )
        const available = rows[0]?.available ?? 0
        if (questionCount > available) {
          await client.query("ROLLBACK")
          return fail(available ? `Only ${available} eligible questions are available for this selection` : "No eligible questions are available for this selection", 422, "INSUFFICIENT_QUESTIONS")
        }
        selected = rows.flatMap(({ question }) => question ? [snapshot(question)] : [])
      }
      await client.query("SELECT pg_advisory_xact_lock(hashtext('mednexus:group-study-pin'))")
      const roomId = `gsr-${crypto.randomUUID()}`
      let pin = ""
      for (let attempt = 0; attempt < 20; attempt++) {
        const candidate = Math.floor(100000 + Math.random() * 900000).toString()
        const exists = await client.query("SELECT 1 FROM mednexus_group_study_rooms WHERE pin=$1", [candidate])
        if (!exists.rows.length) { pin = candidate; break }
      }
      if (!pin) throw new Error("Unable to reserve a room PIN")
      await client.query(
        `INSERT INTO mednexus_group_study_rooms
          (id,pin,host_user_id,module_id,discipline,difficulty,question_count,timer_seconds,status,current_phase,expires_at${theory ? ",study_type" : ""})
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,'lobby','lobby',NOW()+($9||' minutes')::interval${theory ? ",$10" : ""})`,
        [roomId, pin, auth.uid, moduleId, discipline || null, groupStudyNavigationModeToStorage(navigationMode), questionCount, timerSeconds, GROUP_STUDY_RECONNECT_MINUTES, ...(theory ? [studyType] : [])],
      )
      if (academicLevel !== null) {
        await client.query("UPDATE mednexus_group_study_rooms SET academic_level = $1 WHERE id = $2", [academicLevel, roomId])
      }
      for (let position = 0; position < selected.length; position++) {
        const question = selected[position]
        await client.query(
          `INSERT INTO mednexus_group_study_room_questions(id,room_id,question_id,position,question_snapshot)
           VALUES($1,$2,$3,$4,$5::jsonb)`,
          [`gsq-${crypto.randomUUID()}`, roomId, question.id, position, JSON.stringify(question)],
        )
        if (!auth.isGuest) await client.query(
          `INSERT INTO mednexus_group_study_question_history
            (user_id,module_id,discipline_scope,question_id,last_selected_at,selection_count)
           VALUES($1,$2,$3,$4,NOW(),1)
           ON CONFLICT(user_id,module_id,discipline_scope,question_id) DO UPDATE
           SET last_selected_at=NOW(),selection_count=mednexus_group_study_question_history.selection_count+1`,
          [auth.uid, moduleId, disciplineScope, question.id],
        )
      }
      await client.query(
        `INSERT INTO mednexus_group_study_memberships
          (id,room_id,user_id,is_guest,role,ready,connection_status,first_eligible_question)
         VALUES($1,$2,$3,$4,'host',TRUE,'online',0)`,
        [`gsm-${crypto.randomUUID()}`, roomId, auth.uid, auth.isGuest],
      )
      await client.query("COMMIT")
      return NextResponse.json({ roomId, pin, invitationPath: `/group-study/${pin}` }, { status: 201 })
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
  } catch (error) {
    console.error("[group-study POST]", error)
    const databaseCode = typeof (error as { code?: unknown }).code === "string" ? (error as { code: string }).code : null
    if (databaseCode === "42501") return fail("Group Study is temporarily unavailable", 503, "SCHEMA_PERMISSION_REQUIRED")
    return fail(databaseCode ? `Unable to create Group Study room (database ${databaseCode})` : "Unable to create Group Study room", 500, "SERVER_ERROR")
  }
}
