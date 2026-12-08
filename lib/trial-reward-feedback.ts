export type TrialRewardBudget = {
  enabled: boolean
  correctNP: number
  incorrectNP: number
  streakNP: readonly { minimum: number; bonus: number }[]
  xp: { correct: number; incorrect: number; streak5: number; streak10: number }
}

export function previewTrialAnswerRewards(
  budget: TrialRewardBudget,
  attempts: readonly { id: string; correct: boolean }[],
  questionId: string,
) {
  if (!budget.enabled) return undefined
  let streak = 0
  for (const attempt of attempts) {
    streak = attempt.correct ? streak + 1 : 0
    if (attempt.id !== questionId) continue
    if (!attempt.correct) return { id: attempt.id, np: budget.incorrectNP, xp: budget.xp.incorrect }
    const streakNP = [...budget.streakNP].reverse().find(rule => streak >= rule.minimum)?.bonus ?? 0
    const streakXP = streak >= 10 ? budget.xp.streak10 : streak >= 5 ? budget.xp.streak5 : 0
    return { id: attempt.id, np: budget.correctNP + streakNP, xp: budget.xp.correct + streakXP }
  }
}
