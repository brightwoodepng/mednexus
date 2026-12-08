import { beforeEach, describe, expect, it, vi } from "vitest"
import { getModulePackRevision, getQuestionPage } from "@/lib/question-bank-server"
import { getSharedModulePackPage } from "@/lib/shared-module-pack"

vi.mock("@/lib/question-bank-server", () => ({
  getModulePackRevision: vi.fn(),
  getQuestionPage: vi.fn(),
}))

vi.mock("next/cache", () => ({
  unstable_cache: (load: (...args: unknown[]) => Promise<string>) => {
    const cache = new Map<string, string>()
    return async (...args: unknown[]) => {
      const key = JSON.stringify(args)
      if (!cache.has(key)) cache.set(key, await load(...args))
      return cache.get(key)
    }
  },
}))

const updatedAt = "2026-12-08T21:00:00.000Z"
const page = { questions: [], total: 0, updatedAt }

describe("shared offline module pages", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(getModulePackRevision).mockResolvedValue(updatedAt)
    vi.mocked(getQuestionPage).mockResolvedValue(page)
  })

  it("checks access for every request and shares reads for the same revision", async () => {
    expect(await getSharedModulePackPage("Blood", "500", 25, 0)).toEqual(page)
    expect(await getSharedModulePackPage("Blood", "500", 25, 0)).toEqual(page)
    expect(getModulePackRevision).toHaveBeenCalledTimes(2)
    expect(getQuestionPage).toHaveBeenCalledTimes(1)

    vi.mocked(getModulePackRevision).mockResolvedValue("2026-12-08T21:01:00.000Z")
    await getSharedModulePackPage("Blood", "500", 25, 0)
    expect(getQuestionPage).toHaveBeenCalledTimes(2)
  })

  it("never serves the cached payload after the access check stops returning a revision", async () => {
    await getSharedModulePackPage("Renal", "500", 25, 0)
    vi.mocked(getModulePackRevision).mockResolvedValue(null)
    const unavailable = { questions: [], total: 0, updatedAt: null }
    vi.mocked(getQuestionPage).mockResolvedValue(unavailable)
    expect(await getSharedModulePackPage("Renal", "500", 25, 0)).toEqual(unavailable)
    expect(getQuestionPage).toHaveBeenCalledTimes(2)
  })
})
