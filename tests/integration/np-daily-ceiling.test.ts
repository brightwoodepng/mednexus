import { readFile } from "node:fs/promises"
import { describe, expect, it } from "vitest"

describe("uncapped NP credits", () => {
  it("credits the full award and preserves ledger idempotency", async () => {
    const ledger = await readFile("lib/np-ledger.ts", "utf8")
    expect(ledger).toContain("const amount = requestedAmount")
    expect(ledger).toContain("ON CONFLICT (user_id, source, source_id) DO NOTHING")
    expect(ledger).toContain("suppressedAmount")
    expect(ledger).toContain('ceilingPolicy: repeatable ? "repeatable_mcq" : "exempt"')
  })

  it("retains reporting without a cap-hits metric", async () => {
    const [ledger, report] = await Promise.all([
      readFile("lib/np-ledger.ts", "utf8"),
      readFile("lib/economy-report.ts", "utf8"),
    ])
    expect(ledger).toContain("dailyCeiling: null")
    expect(report).not.toContain("usersHittingCaps")
    for (const metric of [
      "npCreatedPerSource", "npSpentPerStoreCategory", "dailyRepeatableEarnings",
      "outstandingWalletSupply", "topRepeatedQuestions",
      "topSessions", "bountyCompletionRates",
    ]) expect(report).toContain(metric)
  })
})
