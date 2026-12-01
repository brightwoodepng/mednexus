import { assignImportedGroup, ContentLevelConflict, mcqAudienceKey } from "@/lib/content-academic-levels"
import { isValidLevel } from "@/lib/levels"
import { randomUUID } from "crypto"
import { NextRequest, NextResponse } from "next/server"
import { adminAccessDenied, requireAdminRequest } from "@/lib/admin-access"
import { auditAdmin } from "@/lib/platform-settings"
import { boundedPagination, measuredJson } from "@/lib/api-efficiency"

export async function GET(req: NextRequest) {
  const queryStartedAt = performance.now()
  const canMcq = await requireAdminRequest(req, "manage_mcq_content")
  const canTheory = await requireAdminRequest(req, "manage_theory_content")
  if (!canMcq && !canTheory) return adminAccessDenied(req)
  const { default: pool } = await import("@/lib/db")
  const { page, pageSize, offset } = boundedPagination(req.nextUrl.searchParams)
  const bank = req.nextUrl.searchParams.get("bank")
  const trash = req.nextUrl.searchParams.get("trash") === "true"
  const values: Array<string | number> = []
  const clauses = [trash ? "deleted_at IS NOT NULL" : "deleted_at IS NULL"]
  if (bank === "mcq" || bank === "theory") { values.push(bank); clauses.push(`bank=$${values.length}`) }
  const where = `WHERE ${clauses.join(" AND ")}`
  values.push(pageSize, offset)
  const limitIndex = values.length - 1
  const result = await pool.query(`SELECT id,bank,source_name,status,total_count,valid_count,error_count,created_at,updated_at,committed_at,deleted_at,COUNT(*) OVER()::int AS total_rows FROM mednexus_content_import_jobs ${where} ORDER BY created_at DESC LIMIT $${limitIndex} OFFSET $${limitIndex + 1}`, values)
  const payload = { jobs: result.rows.map((row) => ({
    id: row.id, bank: row.bank, sourceName: row.source_name, status: row.status,
    totalCount: row.total_count, validCount: row.valid_count, errorCount: row.error_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at, committedAt: row.committed_at, deletedAt: row.deleted_at,
  })), pagination: { page, pageSize, total: Number(result.rows[0]?.total_rows ?? 0) } }
  return measuredJson({
    route: "GET /api/admin/content/imports",
    queryStartedAt,
    rowCount: result.rows.length,
    payload,
  })
}

export async function POST(req: NextRequest) {
  const body = await req.json() as { bank?: string; sourceName?: string; classLevel?: unknown; drafts?: unknown[]; errors?: unknown[] }
  const bank = body.bank === "theory" ? "theory" : "mcq"
  const permission = bank === "theory" ? "manage_theory_content" : "manage_mcq_content"
  const admin = await requireAdminRequest(req, permission)
  if (!admin) return adminAccessDenied(req)
  if (!Array.isArray(body.drafts) || body.drafts.length === 0 || body.drafts.length > 1000) return NextResponse.json({ error: "Provide 1–1000 parsed drafts." }, { status: 400 })
  const { default: pool } = await import("@/lib/db")
  if (bank === "mcq") {
    if (!isValidLevel(body.classLevel)) return NextResponse.json({ error: "Choose a valid academic level." }, { status: 400 })
    const classLevel = body.classLevel
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      const locked = await client.query("SELECT updated_at FROM mednexus_questions WHERE id=1 FOR UPDATE")
      if (!locked.rows.length) throw new Error("Question bank is unavailable.")
      const existing = await client.query(`SELECT question.value->>'id' AS id
        FROM mednexus_questions source
        CROSS JOIN LATERAL jsonb_array_elements(COALESCE(source.data,'[]'::jsonb)) question(value)
        WHERE source.id=1`)
      const ids = new Set(existing.rows.map(row => String(row.id)))
      const errors: Array<{ index: number; message: string }> = Array.isArray(body.errors)
        ? body.errors.filter((error): error is { index: number; message: string } => Boolean(error && typeof error === "object" && Number.isInteger((error as { index?: unknown }).index) && typeof (error as { message?: unknown }).message === "string"))
        : []
      const rejected = new Set(errors.map(error => error.index))
      const questions: Record<string, unknown>[] = []
      body.drafts.forEach((draft, index) => {
        if (rejected.has(index)) return
        const record = draft && typeof draft === "object" && !Array.isArray(draft) ? draft as Record<string, unknown> : {}
        const questionId = typeof record.id === "string" ? record.id.trim() : ""
        if (!questionId || typeof record.vignette !== "string" || !Array.isArray(record.options)) {
          errors.push({ index, message: "A question ID, stem and options are required." }); return
        }
        if (ids.has(questionId)) { errors.push({ index, message: `Duplicate question ID: ${questionId}` }); return }
        ids.add(questionId)
        const { importStatus: _status, importIndex: _index, ...question } = record
        questions.push({ ...question, id: questionId, status: "draft", moduleStatus: "draft", updatedAt: new Date().toISOString() })
      })
      for (const module of [...new Set(questions.map(mcqAudienceKey))].sort()) {
        await assignImportedGroup(client, "mcq_module", module, classLevel)
      }
      if (questions.length) await client.query(`UPDATE mednexus_questions
        SET data=COALESCE(data,'[]'::jsonb)||$1::jsonb,updated_at=NOW() WHERE id=1`, [JSON.stringify(questions)])
      const id = `import-${randomUUID()}`
      await client.query(`INSERT INTO mednexus_content_import_jobs
        (id,bank,source_name,source_type,status,total_count,valid_count,error_count,validation_errors,draft_payload,created_by,committed_count,committed_at)
        VALUES($1,'mcq',$2,'parsed','committed',$3,$4,$5,$6::jsonb,'[]'::jsonb,$7,$4,NOW())`,
        [id, String(body.sourceName || "Imported content").slice(0,255), body.drafts.length, questions.length, errors.length, JSON.stringify(errors), admin.uid])
      await auditAdmin(client, admin.uid, "import_drafts", "mcq_import", id, { imported: questions.length, errors: errors.length })
      await client.query("COMMIT")
      return NextResponse.json({ id, status: "committed", imported: questions.length, totalCount: body.drafts.length, errorCount: errors.length, errors }, { status: 201 })
    } catch (error) {
      await client.query("ROLLBACK")
      if (error instanceof ContentLevelConflict) return NextResponse.json({ error: error.message }, { status: 409 })
      console.error("[admin/content/import drafts]", error)
      return NextResponse.json({ error: "MCQ import failed. No drafts were saved." }, { status: 500 })
    } finally { client.release() }
  }
  const draftRecords = body.drafts.map((draft, index) => {
    const record = draft && typeof draft === "object" ? draft as Record<string, unknown> : {}
    return {
      record,
      index,
      id: String(record.id ?? (bank === "theory" ? `theory-staged-${record.sourceOrder ?? index}` : "")),
    }
  })
  const candidateIds = [...new Set(draftRecords.map(item => item.id).filter(Boolean))]
  const existingIds = new Set<string>()
  const theoryResult = await pool.query(
    "SELECT id FROM mednexus_theory_questions WHERE id = ANY($1::text[])",
    [candidateIds],
  )
  for (const question of theoryResult.rows) existingIds.add(String(question.id))
  const seen = new Set<string>()
  const errors: Array<{ index: number; message: string }> = Array.isArray(body.errors) ? body.errors as Array<{ index: number; message: string }> : []
  const drafts = draftRecords.map(({ record, index, id }) => {
    if (!id) errors.push({ index, message: "Question ID is missing." })
    else if (existingIds.has(id) || seen.has(id)) errors.push({ index, message: `Duplicate question ID: ${id}` })
    seen.add(id)
    return { ...record, id, importStatus: "draft", importIndex: index }
  })
  const id = `import-${randomUUID()}`
  await pool.query(`INSERT INTO mednexus_content_import_jobs(id,bank,source_name,source_type,status,total_count,valid_count,error_count,validation_errors,draft_payload,created_by) VALUES($1,$2,$3,'parsed','review',$4,$5,$6,$7::jsonb,$8::jsonb,$9)`,
    [id, bank, String(body.sourceName || "Imported content").slice(0, 255), drafts.length, Math.max(0, drafts.length - errors.length), errors.length, JSON.stringify(errors), JSON.stringify(drafts), admin.uid])
  await auditAdmin(pool, admin.uid, "stage", `${bank}_import`, id, { total: drafts.length, errors: errors.length })
  return NextResponse.json({ id, status: "review", totalCount: drafts.length, errorCount: errors.length }, { status: 201 })
}
