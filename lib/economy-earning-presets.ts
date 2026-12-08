import { ECONOMY_CONFIG, type EconomyConfig } from "@/lib/economy-config"
import { XP_CONFIG } from "@/lib/xp-config"

export const earningPresets = [
  { name: "Easy", npPerCorrect: 50, xpPerCorrect: 20 },
  { name: "Moderate", npPerCorrect: 35, xpPerCorrect: 15 },
  { name: "Difficult", npPerCorrect: 20, xpPerCorrect: 10 },
] as const

export function applyEarningPreset(np: EconomyConfig, xp: typeof XP_CONFIG, preset: typeof earningPresets[number]) {
  const { npPerCorrect, xpPerCorrect } = preset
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
