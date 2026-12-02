import "server-only"
import type { Pool, PoolClient } from "pg"
import { academicAccessEnabled, canReadAcademicMcqModule, mcqAcademicAccess } from "@/lib/content-academic-levels"

const audienceKey = "_mednexusAssessmentAudience"

export function assessmentLevelsSql(assessment: string) {
  return `(SELECT item.value->'${audienceKey}'
    FROM jsonb_array_elements(COALESCE(${assessment}.question_snapshot, '[]'::jsonb)) item(value)
    WHERE item.value ? '${audienceKey}' LIMIT 1)`
}

export function withAssessmentLevelsSql(snapshot: string, levels: string) {
  return `(COALESCE((
    SELECT jsonb_agg(item.value ORDER BY item.position)
    FROM jsonb_array_elements(COALESCE(${snapshot}, '[]'::jsonb)) WITH ORDINALITY item(value,position)
    WHERE NOT item.value ? '${audienceKey}'
  ), '[]'::jsonb) || jsonb_build_array(jsonb_build_object('${audienceKey}', ${levels}::jsonb)))`
}

export function assessmentAudienceSql(assessment: string, level: string, admin: string) {
  const levels = assessmentLevelsSql(assessment)
  return `(${admin}::boolean OR CASE WHEN ${levels} IS NOT NULL
    THEN COALESCE(${levels} ? ${level}::text, FALSE)
    ELSE ${academicAccessEnabled() ? mcqAcademicAccess(`jsonb_build_object('module', ${assessment}.module_name)`, level) : 'TRUE'}
    END)`
}

export async function canAccessAssessment(client: Pool | PoolClient, row: { class_levels?: unknown; module_name?: unknown }, level: string) {
  if (Array.isArray(row.class_levels)) return row.class_levels.includes(level)
  return canReadAcademicMcqModule(client, row.module_name, level)
}
