import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  query: vi.fn(), poolQuery: vi.fn(), preview: vi.fn(), award: vi.fn(),
  audit: vi.fn(), credit: vi.fn(),
}))
vi.mock("@/lib/db", () => ({ default: {
  query: mocks.poolQuery,
  connect: async () => ({ query: mocks.query, release: vi.fn() }),
} }))
vi.mock("@/lib/admin-access", () => ({
  requireAdminRequest: async () => ({ uid: "operator", role: "SUPER_ADMIN" }),
}))
vi.mock("@/lib/platform-settings", () => ({ auditAdmin: mocks.audit }))
vi.mock("@/lib/np-ledger", () => ({ applyNPCredits: mocks.credit }))
vi.mock("@/lib/economy-seasons", () => ({
  assertEconomySeasonSchema: async () => {},
  EconomySeasonSchemaError: Error,
}))
vi.mock("@/lib/admin-ranking-rewards", () => ({
  previewRankingRewards: mocks.preview,
  awardRankingRewards: mocks.award,
  rankingPrizeRules: () => ({ weekly: { minimumQuestions: 75, prizes: [100] } }),
}))

import { POST } from "@/app/api/admin/economy-seasons/route"

function post(body: object) {
  return POST(new NextRequest("http://localhost/api/admin/economy-seasons", {
    method: "POST", body: JSON.stringify(body),
  }))
}

const payout = {
  action: "award_rewards", period: "weekly", periodKey: "2026-11-23",
  confirmation: "FINALIZE 2026-11-23", fingerprint: "current-preview",
}
const preview = { totalNP: 100, fingerprint: "current-preview", alreadyFinalized: false }

describe("admin economy writes", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.poolQuery.mockResolvedValue({ rows: [] })
    mocks.preview.mockResolvedValue(preview)
    mocks.query.mockImplementation(async (sql: string) => {
      if (sql.includes("LOWER(r.index_number)=ANY")) {
        return { rows: [{ uid: "learner", index_number: "SM/1", name: "Learner" }] }
      }
      if (sql.includes("FROM mednexus_economy_seasons WHERE status='active'")) return { rows: [{ id: "wallet" }] }
      return { rows: [] }
    })
  })

  it("credits a gift entered without a reason", async () => {
    const response = await post({ action: "gift_np", gifts: [{ indexNumber: "SM/1", amount: 200 }] })
    expect(response.status).toBe(200)
    expect(mocks.credit).toHaveBeenCalledWith(expect.anything(), "learner", [
      expect.objectContaining({ amount: 200, metadata: expect.objectContaining({ reason: "" }) }),
    ])
    expect(mocks.query.mock.calls.at(-1)?.[0]).toBe("COMMIT")
  })

  it("rejects stale previews and already finalized periods", async () => {
    expect((await post({ ...payout, fingerprint: "stale" })).status).toBe(409)
    mocks.preview.mockResolvedValueOnce({ ...preview, alreadyFinalized: true })
    expect((await post(payout)).status).toBe(409)
    expect(mocks.award).not.toHaveBeenCalled()
  })

  it("finalizes the preview under a transaction lock", async () => {
    expect((await post(payout)).status).toBe(200)
    expect(mocks.query.mock.calls[1][0]).toContain("pg_advisory_xact_lock")
    expect(mocks.award).toHaveBeenCalledWith(expect.anything(), "wallet", "weekly", payout.periodKey, preview, "operator")
    expect(mocks.query.mock.calls.at(-1)?.[0]).toBe("COMMIT")
  })
})
