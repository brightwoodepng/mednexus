import { NextRequest, NextResponse } from "next/server"
import { adminAccessDenied, requireAdminRequest } from "@/lib/admin-access"
import { isContentGroupKind, validateContentLevels } from "@/lib/content-academic-levels"
import pool from "@/lib/db"

const contentGroups = `
  SELECT 'mcq_module' AS kind,
         COALESCE(NULLIF(BTRIM(q.value->>'module'), ''), NULLIF(BTRIM(q.value->>'subject'), ''), 'Unassigned') AS id,
         COALESCE(NULLIF(BTRIM(q.value->>'module'), ''), NULLIF(BTRIM(q.value->>'subject'), ''), 'Unassigned') AS name
  FROM mednexus_questions bank
  CROSS JOIN LATERAL jsonb_array_elements(bank.data) q(value)
  WHERE bank.id = 1
  GROUP BY 1, 2, 3
  UNION ALL
  SELECT 'theory_module', m.id, m.name FROM mednexus_theory_modules m
  JOIN mednexus_theory_collections c ON c.id = m.collection_id
  WHERE c.kind = 'end_of_module' AND m.deleted_at IS NULL
  UNION ALL
  SELECT 'theory_year_discipline', d.id, d.name FROM mednexus_theory_disciplines d
  JOIN mednexus_theory_collections c ON c.id = d.collection_id
  WHERE c.kind = 'end_of_year' AND d.deleted_at IS NULL
`

async function academicLevelsReady() {
  const result = await pool.query("SELECT to_regclass('public.mednexus_content_academic_levels') AS relation")
  return Boolean(result.rows[0]?.relation)
}

function migrationNeeded() {
  return NextResponse.json({ error: "Apply the academic-level database migration before editing content levels." }, { status: 503 })
}

export async function GET(req: NextRequest) {
  const [mcq, theory] = await Promise.all([
    requireAdminRequest(req, "manage_mcq_content"),
    requireAdminRequest(req, "manage_theory_content"),
  ])
  if (!mcq && !theory) return adminAccessDenied(req)
  if (!await academicLevelsReady()) return migrationNeeded()
  const kinds = [
    ...(mcq ? ["mcq_module"] : []),
    ...(theory ? ["theory_module", "theory_year_discipline"] : []),
  ]
  const { rows } = await pool.query(
    `SELECT g.kind, g.id, g.name, COALESCE(a.class_levels, '{}') AS levels
     FROM (${contentGroups}) g
     LEFT JOIN mednexus_content_academic_levels a ON a.group_kind = g.kind AND a.group_id = g.id
     WHERE g.kind = ANY($1::text[]) ORDER BY g.kind, g.name, g.id`,
    [kinds],
  )
  return NextResponse.json({ groups: rows }, { headers: { "Cache-Control": "private, no-store" } })
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null)
  if (!body || !isContentGroupKind(body.kind) || typeof body.id !== "string") {
    return NextResponse.json({ error: "Choose a content group." }, { status: 400 })
  }
  const admin = await requireAdminRequest(req, body.kind === "mcq_module" ? "manage_mcq_content" : "manage_theory_content")
  if (!admin) return adminAccessDenied(req)
  if (!await academicLevelsReady()) return migrationNeeded()
  const levels = validateContentLevels(body.levels)
  if (!levels?.length) return NextResponse.json({ error: "Choose at least one academic level." }, { status: 400 })

  const updated = await pool.query(
    `INSERT INTO mednexus_content_academic_levels (group_kind, group_id, class_levels)
       SELECT g.kind, g.id, $3::text[] FROM (${contentGroups}) g WHERE g.kind = $1 AND g.id = $2
     ON CONFLICT (group_kind, group_id) DO UPDATE
       SET class_levels = EXCLUDED.class_levels, updated_at = NOW()
     RETURNING class_levels AS levels`,
    [body.kind, body.id, levels],
  )
  if (!updated.rowCount) return NextResponse.json({ error: "Content group was not found." }, { status: 404 })
  return NextResponse.json(updated.rows[0])
}
