import { describe, expect, it, vi } from "vitest"
import { settleQuizReward, type QueuedQuizReward } from "@/lib/queued-quiz-rewards"

const attempt: QueuedQuizReward = {
  attemptId: "1796810400000", mode: "trial", finishedAt: "2026-12-09T10:10:00.000Z",
  orderedAnswers: [{ questionId: "q1", answer: "b" }, { questionId: "q2", answer: null }],
}

describe("queued quiz rewards", () => {
  it("uses the same attempt identifier after a failed payout", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce({ sessionId: "server-1" }).mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ sessionId: "server-1" }).mockResolvedValueOnce({}).mockResolvedValueOnce({ earned: 50, xpEarned: 20 })
    await expect(settleQuizReward(attempt, request)).rejects.toThrow("offline")
    await expect(settleQuizReward(attempt, request)).resolves.toMatchObject({ earned: 50, xpEarned: 20 })
    expect(request.mock.calls[0]).toEqual(request.mock.calls[3])
    expect(request.mock.calls[1][2]).toMatchObject({ sessionId: "server-1", answers: { q1: "b", q2: null } })
    expect(request.mock.calls[2]).toEqual(request.mock.calls[5])
  })

  it("reuses an already started server session", async () => {
    const request = vi.fn().mockResolvedValue({})
    await settleQuizReward({ ...attempt, sessionId: "server-1" }, request)
    expect(request.mock.calls.map(call => call[1])).toEqual(["PATCH", "POST"])
  })
})
