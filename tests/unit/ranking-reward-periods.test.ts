import { describe, expect, it } from "vitest"
import { previousRankingPeriod, rankingRewardWindow } from "@/lib/ranking-reward-periods"
import { ECONOMY_CONFIG } from "@/lib/economy-config"
import { XP_CONFIG } from "@/lib/xp-config"
import { applyEarningPreset, earningPresets, earningPresetRates } from "@/lib/economy-earning-presets"
import { validateEconomyConfig } from "@/lib/economy-runtime-config"

describe("ranking rewards", () => {
  const now = new Date("2026-12-04T00:00:00Z")

  it("opens the previous complete Monday-to-Monday week and calendar month", () => {
    expect(previousRankingPeriod("weekly", now)).toBe("2026-11-23")
    expect(rankingRewardWindow("weekly", "2026-11-23", now)?.end?.toISOString()).toBe("2026-11-30T00:00:00.000Z")
    expect(previousRankingPeriod("monthly", now)).toBe("2026-11")
    expect(rankingRewardWindow("monthly", "2026-11", now)?.end?.toISOString()).toBe("2026-12-01T00:00:00.000Z")
  })

  it("rejects incomplete periods, invalid dates and alternate lifetime keys", () => {
    expect(rankingRewardWindow("weekly", "2026-11-30", now)).toBeNull()
    expect(rankingRewardWindow("weekly", "2026-11-24", now)).toBeNull()
    expect(rankingRewardWindow("weekly", "2026-02-30", now)).toBeNull()
    expect(rankingRewardWindow("monthly", "2026-12", now)).toBeNull()
    expect(rankingRewardWindow("alltime", "2026-11", now)).toBeNull()
    expect(rankingRewardWindow("alltime", "lifetime", now)).toEqual({ start: null, end: null })
  })

  it("uses current store pricing and preserves prices, caps and clinical thresholds", () => {
    const np = { ...ECONOMY_CONFIG, store: { ...ECONOMY_CONFIG.store, catalog: {
      ...ECONOMY_CONFIG.store.catalog, frame_mythic_heartbeat: { ...ECONOMY_CONFIG.store.catalog.frame_mythic_heartbeat, price: 40000 },
    } } }
    expect(earningPresets.map(preset => earningPresetRates(np, preset).npPerCorrect)).toEqual([500, 290, 200])
    for (const preset of earningPresets) {
      const draft = applyEarningPreset(np, XP_CONFIG, preset)
      expect(validateEconomyConfig(draft.np, draft.xp)).toEqual([])
      expect(draft.np.store).toEqual(np.store)
      expect(draft.np.repeatableDailyCeiling).toBe(np.repeatableDailyCeiling)
      expect(draft.xp.clinicalRanks).toEqual(XP_CONFIG.clinicalRanks)
    }
  })
})
