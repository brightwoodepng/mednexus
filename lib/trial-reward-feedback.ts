export type TrialRewardBudget = {
  date: string
  remainingNP: number
  remainingXP: number
  remainingIncorrectXP: number
  correctNP: number
  streakNP: readonly { minimum: number; bonus: number }[]
  repeatMultipliers: readonly number[]
  disciplineLimit: number
  repeats: Record<string, number>
  disciplineTotals: Record<string, number>
  xp: { correct: number; incorrect: number; streak5: number; streak10: number }
}

export function previewTrialAnswerRewards(
  budget: TrialRewardBudget,
  attempts: readonly { id: string; discipline: string; correct: boolean }[],
  questionId: string,
) {
  let remainingNP = budget.remainingNP
  let remainingXP = budget.remainingXP
  let remainingIncorrectXP = budget.remainingIncorrectXP
  let streak = 0
  const disciplineTotals = new Map(Object.entries(budget.disciplineTotals))
  // The ledger applies the competitive cap to correct-answer XP first.
  const rewards = attempts.map(attempt => {
    streak = attempt.correct ? streak + 1 : 0
    if (!attempt.correct) return { ...attempt, np: 0, xp: 0 }

    const multiplier = budget.repeatMultipliers[budget.repeats[attempt.id] ?? 0] ?? 0
    const streakNP = [...budget.streakNP].reverse().find(rule => streak >= rule.minimum)?.bonus ?? 0
    const disciplineTotal = disciplineTotals.get(attempt.discipline) ?? 0
    const uncappedNP = disciplineTotal < budget.disciplineLimit
      ? Math.floor(budget.correctNP * multiplier) + Math.floor(streakNP * multiplier)
      : 0
    disciplineTotals.set(attempt.discipline, disciplineTotal + uncappedNP)
    const np = Math.min(remainingNP, uncappedNP)
    remainingNP -= np
    const baseNP = budget.correctNP + streakNP
    const xpMultiplier = baseNP > 0 ? uncappedNP / baseNP : 0
    const streakXP = streak >= 10 ? budget.xp.streak10 : streak >= 5 ? budget.xp.streak5 : 0
    const xp = Math.min(remainingXP, Math.floor(budget.xp.correct * xpMultiplier) + Math.floor(streakXP * xpMultiplier))
    remainingXP -= xp
    return { ...attempt, np, xp }
  })
  for (const reward of rewards) {
    if (reward.correct) continue
    reward.xp = Math.min(remainingXP, remainingIncorrectXP, Math.floor(budget.xp.incorrect))
    remainingXP -= reward.xp
    remainingIncorrectXP -= reward.xp
  }
  return rewards.find(reward => reward.id === questionId)
}
