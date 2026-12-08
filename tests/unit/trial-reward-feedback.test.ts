import { describe, expect, it } from "vitest"
import { previewTrialAnswerRewards, type TrialRewardBudget } from "@/lib/trial-reward-feedback"

const budget: TrialRewardBudget = {
  date: "2026-12-08", remainingNP: 10, remainingXP: 30, remainingIncorrectXP: 1,
  correctNP: 5, streakNP: [], repeatMultipliers: [1, 0.5],
  disciplineLimit: 1000, repeats: {}, disciplineTotals: {},
  xp: { correct: 10, incorrect: 1, streak5: 2, streak10: 3 },
}
const correct = [{ id: "a", discipline: "Test", correct: true }, { id: "b", discipline: "Test", correct: true }]

describe("Trial Game Mode reward feedback", () => {
  it("honors remaining daily balances independently", () => {
    expect(previewTrialAnswerRewards({ ...budget, remainingNP: 5 }, correct, "a")).toMatchObject({ np: 5, xp: 10 })
    expect(previewTrialAnswerRewards({ ...budget, remainingNP: 5 }, correct, "b")).toMatchObject({ np: 0, xp: 10 })
    expect(previewTrialAnswerRewards({ ...budget, remainingXP: 10 }, correct, "b")).toMatchObject({ np: 5, xp: 0 })
  })

  it("suppresses capped repeats and remembers the incorrect-answer XP budget", () => {
    expect(previewTrialAnswerRewards({ ...budget, repeats: { a: 2 } }, correct, "a")).toMatchObject({ np: 0, xp: 0 })
    const incorrect = correct.map(attempt => ({ ...attempt, correct: false }))
    expect(previewTrialAnswerRewards(budget, incorrect, "a")).toMatchObject({ np: 0, xp: 1 })
    expect(previewTrialAnswerRewards(budget, incorrect, "b")).toMatchObject({ np: 0, xp: 0 })
  })

  it("uses the configured reward and discipline limits", () => {
    expect(previewTrialAnswerRewards({ ...budget, correctNP: 7 }, correct, "a")).toMatchObject({ np: 7 })
    expect(previewTrialAnswerRewards({ ...budget, disciplineTotals: { Test: 1000 } }, correct, "a")).toMatchObject({ np: 0, xp: 0 })
  })
})
