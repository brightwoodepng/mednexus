import { describe, expect, it } from "vitest"
import { XP_CONFIG } from "@/lib/xp-config"
import { accuracyXP, sessionXPCredits } from "@/lib/xp-ledger"

describe("XP economy", () => {
  it("awards the configured amount for repeated correct answers", () => {
    const awards = sessionXPCredits({
      userId: "u", seasonId: "s", sessionId: "session", mode: "trial",
      attempts: Array.from({ length: 3 }, () => ({ isCorrect: true })),
      meaningfulCompletion: true, accuracy: 100,
    })
    expect(awards.find(award => award.sourceId === "session:correct")?.amount).toBe(3 * XP_CONFIG.trial.correct)
  })

  it("keeps Trial rewards independent of visual gamification", () => {
    const input = { userId: "u", seasonId: "s", sessionId: "session", mode: "trial", attempts: Array.from({ length: 10 }, (_, index) => ({ isCorrect: true, currentStreak: index + 1 })), rewardMultipliers: Array(10).fill(1), meaningfulCompletion: true, accuracy: 100 }
    const rewards = sessionXPCredits(input)
    expect(rewards.reduce((sum, reward) => sum + reward.amount, 0)).toBe(133)
    expect(rewards.some(reward => reward.sourceId.endsWith("completion-10"))).toBe(true)
  })

  it("uses only the highest accuracy band", () => {
    expect(accuracyXP(96, XP_CONFIG.exam)).toBe(75)
    expect(accuracyXP(86, XP_CONFIG.exam)).toBe(50)
    expect(accuracyXP(71, XP_CONFIG.exam)).toBe(25)
  })

  it("keeps XP non-spendable by defining no conversion or store price", () => {
    expect("store" in XP_CONFIG).toBe(false)
  })

  it("uses a long lifetime ladder with meaningful one-time NP milestones", () => {
    expect(XP_CONFIG.clinicalRanks).toHaveLength(12)
    expect(XP_CONFIG.clinicalRanks[0]).toEqual({ name: "Medical Student", minimumXP: 0, npReward: 0 })
    expect(XP_CONFIG.clinicalRanks.at(-1)).toEqual({ name: "Consultant", minimumXP: 1_500_000, npReward: 7_500 })
    expect(XP_CONFIG.clinicalRanks.slice(1).every((rank, index) => rank.minimumXP > XP_CONFIG.clinicalRanks[index].minimumXP)).toBe(true)
    expect(XP_CONFIG.clinicalRanks.slice(1).every(rank => rank.npReward >= 500)).toBe(true)
  })
})
