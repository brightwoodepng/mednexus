import { ECONOMY_CONFIG, type EconomyConfig } from "@/lib/economy-config"
import { XP_CONFIG } from "@/lib/xp-config"

export const earningPresets = [
  { name: "Easy", target: 25, xpPerCorrect: 16 },
  { name: "Moderate", target: 50, xpPerCorrect: 10 },
  { name: "Difficult", target: 100, xpPerCorrect: 5 },
] as const

export function earningPresetRates(np: EconomyConfig, preset: typeof earningPresets[number]) {
  const price = np.store.catalog.lifeline_freeze?.price ?? ECONOMY_CONFIG.store.catalog.lifeline_freeze.price
  const npPerCorrect = Math.max(1, Math.ceil(price / preset.target))
  return { price, npPerCorrect, xpPerCorrect: preset.xpPerCorrect, answers: Math.ceil(price / npPerCorrect) }
}

export function applyEarningPreset(np: EconomyConfig, xp: typeof XP_CONFIG, preset: typeof earningPresets[number]) {
  const { npPerCorrect, xpPerCorrect } = earningPresetRates(np, preset)
  const scale = (base: number, rate: number, reference: number) => Math.max(1, Math.round(base * rate / reference))
  return {
    np: {
      ...np,
      questionRewards: { ...np.questionRewards, trialTutor: { ...np.questionRewards.trialTutor, correct: npPerCorrect } },
      examRewards: { ...np.examRewards, baseCap: scale(ECONOMY_CONFIG.examRewards.baseCap, npPerCorrect, 5) },
      gameRewards: {
        ...np.gameRewards,
        solo: { ...np.gameRewards.solo, correctAnswer: scale(ECONOMY_CONFIG.gameRewards.solo.correctAnswer, npPerCorrect, 5) },
        groupStudy: { ...np.gameRewards.groupStudy, correctAnswer: npPerCorrect },
        multiplayer: { ...np.gameRewards.multiplayer, correctAnswer: npPerCorrect },
      },
    },
    xp: {
      ...xp,
      trial: { ...xp.trial, correct: xpPerCorrect },
      exam: { ...xp.exam, correct: scale(XP_CONFIG.exam.correct, xpPerCorrect, 10) },
      solo: { ...xp.solo, correct: scale(XP_CONFIG.solo.correct, xpPerCorrect, 10) },
      groupStudy: { ...xp.groupStudy, correct: xpPerCorrect },
      multiplayer: { ...xp.multiplayer, correct: scale(XP_CONFIG.multiplayer.correct, xpPerCorrect, 10) },
    },
  }
}
