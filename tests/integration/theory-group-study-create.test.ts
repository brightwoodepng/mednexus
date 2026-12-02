import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mock = vi.hoisted(() => ({ query: vi.fn(), ready: vi.fn(), questions: vi.fn(), auth: vi.fn() }))
vi.mock("@/lib/db", () => ({ default: { query: mock.query, connect: async () => ({ query: mock.query, release: vi.fn() }) }, ensureGroupStudySchema: vi.fn() }))
vi.mock("@/lib/request-auth", () => ({ requireAuthenticatedUser: mock.auth }))
vi.mock("@/lib/theory-group-study-server", () => ({ theoryGroupSchemaReady: mock.ready, theoryGroupQuestions: mock.questions, theoryGroupOptions: vi.fn() }))
import { GET, POST } from "@/app/api/group-study/route"

beforeEach(() => {
  vi.clearAllMocks()
  mock.auth.mockResolvedValue({ uid: "host", isGuest: true })
  mock.ready.mockResolvedValue(true)
  mock.questions.mockResolvedValue([{ id: "t1", collectionTitle: "End of Module", moduleName: "Renal", disciplineName: "Physiology", title: "Filtration", prompt: "Explain filtration", modelAnswer: "", hasAnswer: false, keyMarkingPoints: [], media: [] }])
  mock.query.mockResolvedValue({ rows: [], rowCount: 0 })
})
afterEach(() => vi.unstubAllEnvs())

const create = (body: object) => POST(new Request("https://mednexus.test/api/group-study", { method: "POST", body: JSON.stringify(body) }))

describe("Theory room creation and rollout", () => {
  it("creates a prompt-only snapshot and persists the Theory room type", async () => {
    const response = await create({ studyType: "theory", setId: "set1", questionCount: 1, timerSeconds: 300 })
    expect(response.status).toBe(201)
    const inserts = mock.query.mock.calls.filter(([sql]) => sql.includes("INSERT INTO mednexus_group_study_rooms"))
    expect(inserts).toHaveLength(1)
    expect(inserts[0][0]).toContain("study_type")
    expect(inserts[0][1].at(-1)).toBe("theory")
    const snapshot = mock.query.mock.calls.find(([sql]) => sql.includes("INSERT INTO mednexus_group_study_room_questions"))!
    expect(JSON.parse(snapshot[1][4])).toMatchObject({ id: "t1", theory: { hasAnswer: false, prompt: "Explain filtration" } })
  })
  it("holds back only Theory creation before the migration", async () => {
    mock.ready.mockResolvedValue(false)
    const response = await create({ studyType: "theory", setId: "set1", questionCount: 1 })
    expect(response.status).toBe(503)
    expect((await response.json()).code).toBe("THEORY_SCHEMA_REQUIRED")
    expect(mock.questions).not.toHaveBeenCalled()
    expect(mock.query).not.toHaveBeenCalled()
  })
  it("rejects answer-ahead for Theory", async () => {
    expect((await create({ studyType: "theory", setId: "set1", questionCount: 1, navigationMode: "answer_ahead" })).status).toBe(400)
  })
  it("rejects counts beyond the published set", async () => {
    expect((await create({ studyType: "theory", setId: "set1", questionCount: 2 })).status).toBe(422)
  })
  it("does not require new schema fields when creating MCQ rooms", async () => {
    mock.query.mockImplementation(async (sql: string) => sql.includes("WITH eligible AS MATERIALIZED")
      ? { rows: [{ available: 1, question: { id: "m1", module: "Renal", subject: "Physiology", vignette: "MCQ", options: [{ id: "A", text: "A" }, { id: "B", text: "B" }], correctAnswer: "A", explanation: null } }] }
      : { rows: [], rowCount: 0 })
    const response = await create({ moduleId: "Renal", questionCount: 1 })
    expect(response.status).toBe(201)
    expect(mock.ready).not.toHaveBeenCalled()
    const insert = mock.query.mock.calls.find(([sql]) => sql.includes("INSERT INTO mednexus_group_study_rooms"))!
    expect(insert[0]).not.toContain("study_type")
    expect(insert[1]).toHaveLength(9)
  })
})

describe("MCQ room transfer", () => {
  it("returns setup counts without selecting question bodies in the final projection", async () => {
    mock.query.mockResolvedValue({ rows: [{ module_id: "Renal", discipline: "Physiology", count: 12 }] })
    const response = await GET(new Request("https://mednexus.test/api/group-study"))
    expect(await response.json()).toEqual({
      canCreate: true,
      modules: [{ id: "Renal", total: 12, disciplines: [{ name: "Physiology", count: 12 }] }],
    })
    const [sql, params] = mock.query.mock.calls[0]
    expect(sql).toMatch(/^SELECT module_id, discipline, COUNT/)
    expect(sql).toContain("GROUP BY module_id, discipline")
    expect(params).toEqual([null])
  })

  it("applies the same academic access rule to setup and room creation", async () => {
    vi.stubEnv("NEXT_PUBLIC_MEDNEXUS_ACADEMIC_ACCESS", "true")
    mock.auth.mockResolvedValue({ uid: "host", isGuest: false })
    mock.query.mockImplementation(async (sql: string) => ({
      rows: sql.includes("SELECT COALESCE(NULLIF(class_level") ? [{ level: "Level 100" }] : [],
    }))
    await GET(new Request("https://mednexus.test/api/group-study"))
    await create({ moduleId: "Renal", questionCount: 1 })
    const bankQueries = mock.query.mock.calls.filter(([sql]) => sql.includes("FROM mednexus_questions bank"))
    expect(bankQueries).toHaveLength(2)
    for (const [sql, params] of bankQueries) {
      expect(sql).toContain("AND $1 = ANY(acl.class_levels)")
      expect(params[0]).toBe("Level 100")
    }
  })

  it.each([true, false])("requests one snapshot with the correct guest rotation scope (%s)", async isGuest => {
    mock.auth.mockResolvedValue({ uid: "host", isGuest })
    const question = { id: "m1", subject: "Physiology", mediaBase64: "A".repeat(200 * 1024), correctAnswer: "A" }
    mock.query.mockImplementation(async (sql: string) => ({
      rows: sql.includes("WITH eligible AS MATERIALIZED") ? [{ available: 50, question }] : [],
    }))
    expect((await create({ moduleId: "Renal", discipline: "Physiology", questionCount: 1 })).status).toBe(201)
    const [sql, params] = mock.query.mock.calls.find(([query]) => query.includes("WITH eligible AS MATERIALIZED"))!
    expect(sql).toContain("LIMIT (CASE WHEN")
    expect(params).toEqual([null, "Renal", "Physiology", 1, isGuest ? null : "host"])
    const snapshots = mock.query.mock.calls.filter(([query]) => query.includes("INSERT INTO mednexus_group_study_room_questions"))
    expect(snapshots).toHaveLength(1)
    expect(JSON.parse(snapshots[0][1][4]).mediaBase64).toHaveLength(200 * 1024)
  })

  it("preserves the insufficient-count response without creating a room", async () => {
    mock.query.mockImplementation(async (sql: string) => ({
      rows: sql.includes("WITH eligible AS MATERIALIZED") ? [{ available: 2, question: null }] : [],
    }))
    const response = await create({ moduleId: "Renal", questionCount: 3 })
    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({ error: "Only 2 eligible questions are available for this selection", code: "INSUFFICIENT_QUESTIONS" })
    expect(mock.query.mock.calls.some(([query]) => query.includes("INSERT INTO mednexus_group_study_rooms"))).toBe(false)
  })
})
