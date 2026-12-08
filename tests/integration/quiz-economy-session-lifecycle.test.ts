import { readFile } from "node:fs/promises"
import { describe, expect, it } from "vitest"

describe("quiz economy session lifecycle", () => {
  it("waits for the scoring session before every quiz payout", async () => {
    const quiz = await readFile("components/quiz-simulator.tsx", "utf8")

    expect(quiz).toContain("scoredSessionPromiseRef")
    expect(quiz).toContain("const sessionId = await scoredSessionPromiseRef.current")
    expect(quiz).not.toContain("scoredSessionIdRef")
  })

  it("finalizes both Trial variants through Submit Block with one payout", async () => {
    const quiz = await readFile("components/quiz-simulator.tsx", "utf8")

    expect(quiz.match(/await submitGameResult\(/g)).toHaveLength(1)
    expect(quiz).toContain("if (submissionStarted.current) return")
    expect(quiz).toContain("earnedNP = data.earned")
    expect(quiz).toContain("earnedXP = data.xpEarned")
    expect(quiz).toContain("onComplete(result, history, earnedNP, earnedXP, payoutError)")
    expect(quiz).not.toContain("setShowGrandFinale(true)")
  })

  it("shows a confirmed Trial award or a visible payout failure on results", async () => {
    const [app, results] = await Promise.all([
      readFile("components/mednexus-app.tsx", "utf8"),
      readFile("components/results-screen.tsx", "utf8"),
    ])

    expect(app).toContain("payoutError={lastResult.payoutError}")
    expect(results).toContain("Verified Nexus Points")
    expect(results).toContain("NP credit was not confirmed")
    expect(results).not.toContain('mode === "exam" && earnedNP !== undefined')
  })

  it("shows verified game-mode rewards on results without estimated awards", async () => {
    const [quiz, results] = await Promise.all([
      readFile("components/quiz-simulator.tsx", "utf8"),
      readFile("components/results-screen.tsx", "utf8"),
    ])
    expect(quiz).not.toContain("estimateTrialQuestionNP")
    expect(results).toContain("Rewards verified")
    expect(results).toContain("Verified Experience")
  })
})
