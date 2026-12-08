import { describe, expect, it } from "vitest"
import { repeatRewardMultiplier } from "@/lib/repeat-rewards"
import { previewTrialAnswerRewards } from "@/lib/trial-reward-feedback"

const rates = {
  enabled: true, correctNP: 5, incorrectNP: 2,
  streakNP: [{ minimum: 5, bonus: 3 }],
  xp: { correct: 10, incorrect: 1, streak5: 2, streak10: 3 },
}
const correct = Array.from({ length: 10 }, (_, index) => ({ id: String(index), correct: true }))

describe("Trial reward feedback", () => {
  it("applies the configured correct and streak rewards throughout a session", () => {
    expect(previewTrialAnswerRewards(rates, correct, "0")).toMatchObject({ np: 5, xp: 10 })
    expect(previewTrialAnswerRewards(rates, correct, "9")).toMatchObject({ np: 8, xp: 13 })
  })

  it("applies the same repeat percentage and maximum to NP and XP", () => {
    const repeatRule = { percent: 50, maxRewardedRepeats: 1 }
    expect(previewTrialAnswerRewards({ ...rates, repeatRule, repeats: { "0": 1 } }, correct, "0"))
      .toMatchObject({ np: 2, xp: 5 })
    expect(previewTrialAnswerRewards({ ...rates, repeatRule, repeats: { "0": 2 } }, correct, "0"))
      .toMatchObject({ np: 0, xp: 0 })
    expect(previewTrialAnswerRewards({ ...rates, repeatRule, repeats: {} }, correct, "0"))
      .toMatchObject({ np: 5, xp: 10 })
  })

  it("compounds the reduction after the second correct answer and stops at the configured repeat limit", () => {
    const rule = { percent: 50, decayPercent: 13, maxRewardedRepeats: 3 }
    expect(repeatRewardMultiplier(0, rule)).toBe(1)
    expect(repeatRewardMultiplier(1, rule)).toBe(0.5)
    expect(repeatRewardMultiplier(2, rule)).toBeCloseTo(0.435)
    expect(repeatRewardMultiplier(3, rule)).toBeCloseTo(0.37845)
    expect(repeatRewardMultiplier(4, rule)).toBe(0)
  })

  it("allows configurable incorrect answer rewards and mode opt-out", () => {
    const attempt = [{ id: "wrong", correct: false }]
    expect(previewTrialAnswerRewards(rates, attempt, "wrong")).toMatchObject({ np: 2, xp: 1 })
    expect(previewTrialAnswerRewards({ ...rates, enabled: false }, attempt, "wrong")).toBeUndefined()
  })
})
