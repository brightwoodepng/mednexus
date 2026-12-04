export const rankingRewardPeriods = ["weekly", "monthly", "alltime"] as const
export type RankingRewardPeriod = typeof rankingRewardPeriods[number]

export const rankingRewardLabels: Record<RankingRewardPeriod, string> = {
  weekly: "Weekly",
  monthly: "Monthly",
  alltime: "All-time",
}

export function previousRankingPeriod(period: RankingRewardPeriod, now = new Date()) {
  if (period === "alltime") return "lifetime"
  if (period === "monthly") {
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7)
  }
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7 - 7)
  return monday.toISOString().slice(0, 10)
}

export function rankingRewardWindow(period: RankingRewardPeriod, key: string, now = new Date()) {
  if (period === "alltime" && key === "lifetime") return { start: null, end: null }
  if (period === "alltime" || !(period === "weekly" ? /^\d{4}-\d{2}-\d{2}$/ : /^\d{4}-\d{2}$/).test(key)) return null
  const date = period === "weekly" ? key : key + "-01"
  const start = new Date(date + "T00:00:00Z")
  if (!Number.isFinite(start.getTime()) || start.toISOString().slice(0, 10) !== date) return null
  const end = new Date(start)
  if (period === "weekly") {
    if (start.getUTCDay() !== 1) return null
    end.setUTCDate(end.getUTCDate() + 7)
  } else {
    end.setUTCMonth(end.getUTCMonth() + 1)
  }
  return end <= now ? { start, end } : null
}
