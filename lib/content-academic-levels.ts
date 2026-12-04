import "server-only"
import type { Pool, PoolClient } from "pg"
import { isValidLevel, type AnyClassLevel } from "@/lib/levels"

export const CONTENT_GROUP_KINDS = ["mcq_module", "theory_module", "theory_year_discipline"] as const
export type ContentGroupKind = typeof CONTENT_GROUP_KINDS[number]

export function isContentGroupKind(value: unknown): value is ContentGroupKind {
  return CONTENT_GROUP_KINDS.some(kind => kind === value)
}

export function mcqAudienceKey(question: Record<string, unknown>) {
  const moduleName = typeof question.module === "string" ? question.module.trim() : ""
  const discipline = typeof question.subject === "string" ? question.subject.trim() : ""
  return moduleName || discipline || "Unassigned"
}

export function validateContentLevels(value: unknown): AnyClassLevel[] | null {
  if (!Array.isArray(value) || !value.every(isValidLevel)) return null
  return [...new Set<AnyClassLevel>(value)]
}

export class ContentLevelConflict extends Error {}

export async function assignImportedGroup(
  client: PoolClient,
  kind: ContentGroupKind,
  groupId: string,
  level: AnyClassLevel,
) {
  const result = await client.query<{ class_levels: string[] }>(
    `INSERT INTO mednexus_content_academic_levels (group_kind, group_id, class_levels)
       VALUES ($1, $2, ARRAY[$3::text])
     ON CONFLICT (group_kind, group_id) DO UPDATE
       SET class_levels = mednexus_content_academic_levels.class_levels
       WHERE $3 = ANY(mednexus_content_academic_levels.class_levels)
     RETURNING class_levels`,
    [kind, groupId, level],
  )
  if (!result.rowCount) {
    throw new ContentLevelConflict("This group already has a different academic level. Review its assignment under Academic Levels before importing.")
  }
}

/** The preview flag keeps existing content available while admins assign audiences. */
export function academicAccessEnabled() {
  return process.env.NEXT_PUBLIC_MEDNEXUS_ACADEMIC_ACCESS === "true"
}

export async function learnerAcademicLevel(auth: { uid: string; isGuest: boolean } | null) {
  if (!auth) return ""
  const { default: pool } = await import("@/lib/db")
  const { rows } = await pool.query<{ level: string }>(
    auth.isGuest
      ? `SELECT class_level AS level
         FROM mednexus_guest_users WHERE uid = $1 AND expires_at > NOW()`
      : `SELECT COALESCE(NULLIF(class_level, ''), level) AS level
         FROM mednexus_registered_users WHERE uid = $1 AND status = 'approved'`,
    [auth.uid],
  )
  const level = rows[0]?.level
  return isValidLevel(level) ? level : ""
}

export function mcqAcademicAccess(question: string, levelParameter: string) {
  if (!academicAccessEnabled()) return `${levelParameter}::text IS NULL`
  return `(${levelParameter}::text IS NULL OR EXISTS (
    SELECT 1 FROM mednexus_content_academic_levels acl
    WHERE acl.group_kind = 'mcq_module'
      AND acl.group_id = COALESCE(NULLIF(BTRIM(${question}->>'module'), ''), NULLIF(BTRIM(${question}->>'subject'), ''), 'Unassigned')
      AND ${levelParameter} = ANY(acl.class_levels)
  ))`
}

/** Applies the same audience rules to Theory lists, joins and direct-ID reads. */
export function theoryLearnerQuery(pool: Pool, level: string | null) {
  return (sql: string, values: unknown[] = []) => {
    if (level === null) return pool.query(sql, values)
    const parameter = `$${values.length + 1}::text`
    const assigned = (kind: ContentGroupKind, id: string) => `EXISTS (
      SELECT 1 FROM mednexus_content_academic_levels scope
      WHERE scope.group_kind = '${kind}' AND scope.group_id = ${id}
        AND ${parameter} = ANY(scope.class_levels)
    )`
    const theoryGroup = (alias: string) => `(
      (${alias}.module_id IS NOT NULL AND ${assigned("theory_module", `${alias}.module_id`)})
      OR (${alias}.module_id IS NULL AND ${assigned("theory_year_discipline", `${alias}.discipline_id`)})
    )`
    const predicates: Record<string, string> = {
      questions: theoryGroup("visible"),
      sets: theoryGroup("visible"),
      modules: assigned("theory_module", "visible.id"),
      disciplines: `(${assigned("theory_year_discipline", "visible.id")}
        OR EXISTS (SELECT 1 FROM mednexus_theory_module_disciplines md
          WHERE md.discipline_id = visible.id AND ${assigned("theory_module", "md.module_id")}))`,
      collections: `EXISTS (SELECT 1 FROM mednexus_theory_sets child
        WHERE child.collection_id = visible.id AND child.status = 'published'
          AND child.deleted_at IS NULL AND ${theoryGroup("child")})`,
    }
    // CTEs shadow the base relations for these read-only learner queries.
    const scopedRelations = Object.entries(predicates).map(([name, predicate]) =>
      `mednexus_theory_${name} AS (
        SELECT visible.* FROM public.mednexus_theory_${name} visible WHERE ${predicate}
      )`).join(", ")
    const query = sql.trimStart()
    const scoped = /^WITH\s+/i.test(query)
      ? query.replace(/^WITH\s+/i, `WITH ${scopedRelations}, `)
      : `WITH ${scopedRelations} ${query}`
    return pool.query(scoped, [...values, level])
  }
}

export async function canReadAcademicMcqModule(client: Pool | PoolClient, moduleName: unknown, level: string) {
  if (!academicAccessEnabled()) return true
  if (typeof moduleName !== "string" || !isValidLevel(level)) return false
  const result = await client.query(
    `SELECT 1 FROM mednexus_content_academic_levels
     WHERE group_kind = 'mcq_module' AND group_id = $1 AND $2 = ANY(class_levels)`,
    [moduleName.trim(), level],
  )
  return Boolean(result.rowCount)
}
