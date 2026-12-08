import { ECONOMY_CONFIG, type EconomyConfig } from "@/lib/economy-config"
import { XP_CONFIG } from "@/lib/xp-config"

export const dailyCorrectAnswers = 20

export const earningPresets = [
  { name: "Easy", days: 4, xpPerCorrect: 25 },
  { name: "Moderate", days: 7, xpPerCorrect: 15 },
  { name: "Difficult", days: 10, xpPerCorrect: 10 },
] as const

export function earningPresetRates(np: EconomyConfig, preset: typeof earningPresets[number]) {
  const catalog = np.store?.catalog ?? ECONOMY_CONFIG.store.catalog
  const premiumItem = Object.entries(catalog).reduce<{ id: string; price: number }>(
    (highest, [id, entry]) => entry.price > highest.price ? { id, price: entry.price } : highest,
    { id: "", price: 0 },
  )
  const npPerCorrect = Math.max(5, 5 * Math.ceil(premiumItem.price / (preset.days * dailyCorrectAnswers * 5)))
  return { ...premiumItem, npPerCorrect, xpPerCorrect: preset.xpPerCorrect, answers: Math.ceil(premiumItem.price / npPerCorrect) }
}

export function applyEarningPreset(np: EconomyConfig, xp: typeof XP_CONFIG, preset: typeof earningPresets[number]) {
  const { npPerCorrect, xpPerCorrect } = earningPresetRates(np, preset)
  const scale = (base: number, rate: number, reference: number) => Math.max(5, 5 * Math.round(base * rate / (reference * 5)))
  return {
    np: {
      ...np,
      questionRewards: { ...np.questionRewards, trialTutor: { ...np.questionRewards.trialTutor, correct: npPerCorrect } },
      examCorrectNP: scale(2, npPerCorrect, 5),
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
