import { readFile } from "node:fs/promises"
import { describe, expect, it } from "vitest"

describe("quiz economy session lifecycle", () => {
  it("saves history and queues rewards before showing results without waiting for the network", async () => {
    const quiz = await readFile("components/quiz-simulator.tsx", "utf8")
    const submit = quiz.slice(quiz.indexOf("const submitBlock"), quiz.indexOf("// Exam timer"))
    expect(submit).toContain("if (submissionStarted.current) return")
    expect(submit).toContain("recordHistory(")
    expect(submit.indexOf("queueQuizReward(")).toBeLessThan(submit.indexOf("onComplete("))
    expect(submit).not.toContain("await")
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
