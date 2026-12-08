import { afterEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ query: vi.fn(), auth: vi.fn(), catalog: vi.fn(), page: vi.fn(), packRevision: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/db", () => ({ default: { query: mocks.query } }))
vi.mock("@/lib/admin-access", () => ({}))
vi.mock("@/lib/request-auth", () => ({ requireAuthenticatedUser: mocks.auth }))
vi.mock("@/lib/question-bank-server", () => ({ getQuestionCatalog: mocks.catalog, getQuestionPage: mocks.page, getModulePackRevision: mocks.packRevision }))

import { GET } from "@/app/api/questions/route"

describe("guest MCQ access", () => {
  afterEach(() => vi.unstubAllEnvs())

  it.each(["Level 200", "Level 500", undefined])("uses the stored class level %s for the catalog and question loads", async (level) => {
    vi.stubEnv("NEXT_PUBLIC_MEDNEXUS_ACADEMIC_ACCESS", "true")
    mocks.auth.mockResolvedValue({ uid: "guest_1", isGuest: true })
    mocks.query.mockResolvedValue({ rows: level ? [{ level }] : [] })
    mocks.catalog.mockResolvedValue({ modules: [] })
    mocks.packRevision.mockResolvedValue(null)
    mocks.page.mockResolvedValue({ questions: [], totalCount: 0 })
    const response = await GET(new NextRequest("http://localhost/api/questions?view=catalog&classLevel=Level+600"))
    expect(response.status).toBe(200)
    expect(mocks.query).toHaveBeenLastCalledWith(expect.stringContaining("mednexus_guest_users WHERE uid = $1 AND expires_at > NOW()"), ["guest_1"])
    expect(mocks.catalog).toHaveBeenLastCalledWith(level ?? "")

    const questions = await GET(new NextRequest("http://localhost/api/questions?view=runtime&module=Example"))
    expect(questions.status).toBe(200)
    expect(mocks.packRevision).toHaveBeenLastCalledWith("Example", level ?? "")
    expect(mocks.page).toHaveBeenLastCalledWith(expect.objectContaining({ moduleName: "Example", academicLevel: level ?? "" }))
  })
})
