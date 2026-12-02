import { NextResponse } from "next/server"
import { requireRegisteredUser, unauthorized } from "@/lib/request-auth"
import { CLASS_LEVELS } from "@/lib/levels"
import pool from "@/lib/db"

export async function PATCH(request: Request) {
  const auth = await requireRegisteredUser(request)
  if (!auth) return unauthorized()
  const body = await request.json().catch(() => null)
  const level = CLASS_LEVELS.find(value => value === body?.classLevel)
  if (!level) return NextResponse.json({ error: "Choose a valid academic level." }, { status: 400 })
  const result = await pool.query(
    "UPDATE mednexus_registered_users SET class_level=$2, level=$2 WHERE uid=$1 AND status='approved' AND COALESCE(NULLIF(class_level,''),level) <> 'Entrance Level' RETURNING class_level",
    [auth.uid, level],
  )
  if (!result.rowCount) return NextResponse.json({ error: "This account cannot change its academic level." }, { status: 403 })
  return NextResponse.json({ classLevel: result.rows[0].class_level }, { headers: { "Cache-Control": "private, no-store" } })
}
