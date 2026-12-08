import { readFile } from "node:fs/promises"
import { describe, expect, it } from "vitest"

describe("economy earning paths", () => {
  it("includes competitive multiplayer hosts in reward eligibility", async () => {
    const scoreRoute = await readFile("app/api/game-rooms/[pin]/score/route.ts", "utf8")

    expect(scoreRoute).toContain('room.mode === "cohort" && p.id === room.host_id')
    expect(scoreRoute).not.toContain("p.id !== room.host_id && !p.isSpectator")
  })

  it("does not let one idle player suppress every valid multiplayer payout", async () => {
    const scoreRoute = await readFile("app/api/game-rooms/[pin]/score/route.ts", "utf8")

    expect(scoreRoute).toContain("if (playerRank <= 0 || total <= 0)")
    expect(scoreRoute).not.toContain("priorMemberMatch")
    expect(scoreRoute).not.toContain("hasMeaningfulServerHistory")
  })

  it("waits for a gamified Trial payout on explicit submission", async () => {
    const quiz = await readFile("components/quiz-simulator.tsx", "utf8")

    expect(quiz).toContain("const data = await submitGameResult(")
    expect(quiz).toContain("if (submissionStarted.current) return")
    expect(quiz).toContain("onClick={onExit} disabled={submitting}")
  })

  it("initializes wallet and daily-login rewards for each signed-in user", async () => {
    const economyContext = await readFile("contexts/economy-context.tsx", "utf8")

    expect(economyContext).toContain("initializedUserId.current !== user.uid")
    expect(economyContext).toContain("initializedUserId.current = null")
    expect(economyContext).not.toContain("initialized.current = true")
  })
})
