export type RepeatRewardRule = { percent: number; decayPercent?: number; maxRewardedRepeats: number }
export const defaultRepeatReward: RepeatRewardRule = { percent: 100, decayPercent: 0, maxRewardedRepeats: 0 }

export function repeatRewardMultiplier(previousCorrect: number, rule = defaultRepeatReward) {
  if (previousCorrect <= 0) return 1
  if (rule.maxRewardedRepeats > 0 && previousCorrect > rule.maxRewardedRepeats) return 0
  return rule.percent / 100 * ((100 - (rule.decayPercent ?? 0)) / 100) ** (previousCorrect - 1)
}

export function hasRepeatReduction(rule = defaultRepeatReward) {
  return rule.percent < 100 || (rule.decayPercent ?? 0) > 0 || rule.maxRewardedRepeats > 0
}
