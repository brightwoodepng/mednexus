import { beforeEach, describe, expect, it, vi } from "vitest"

const { query, requireRegisteredUser } = vi.hoisted(() => ({ query: vi.fn(), requireRegisteredUser: vi.fn() }))
vi.mock("@/lib/db", () => ({ default: { query } }))
vi.mock("@/lib/request-auth", () => ({
  requireRegisteredUser,
  unauthorized: () => new Response(null, { status: 401 }),
}))

import { PATCH } from "@/app/api/auth/class-level/route"

const request = (classLevel: string) => new Request("http://mednexus.test/api/auth/class-level", {
  method: "PATCH",
  body: JSON.stringify({ classLevel, uid: "different-user", role: "SUPER_ADMIN" }),
})

describe("profile academic level", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    requireRegisteredUser.mockResolvedValue({ uid: "signed-in-learner" })
    query.mockResolvedValue({ rowCount: 1, rows: [{ class_level: "Level 500" }] })
  })

  it("changes both level fields for the signed-in account", async () => {
    const response = await PATCH(request("Level 500"))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ classLevel: "Level 500" })
    expect(query).toHaveBeenCalledWith(expect.stringContaining("SET class_level=$2, level=$2"), ["signed-in-learner", "Level 500"])
  })

  it("rejects guest sessions and restricted or unknown levels", async () => {
    requireRegisteredUser.mockResolvedValueOnce(null)
    expect((await PATCH(request("Level 500"))).status).toBe(401)
    expect((await PATCH(request("Entrance Level"))).status).toBe(400)
    expect((await PATCH(request("Level 999"))).status).toBe(400)
    expect(query).not.toHaveBeenCalled()
  })
})
