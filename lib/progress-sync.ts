import type { HistoryEntry, UserProgress, ExamScore } from "@/lib/types"

export type SyncMutation = {
  mutationId?: string
  patch?: Partial<Omit<UserProgress, "history" | "examScores" | "totalAnswered" | "totalCorrect">>
  increments?: { totalAnswered?: number; totalCorrect?: number }
  events?: { history?: HistoryEntry[]; examScores?: ExamScore[] }
  deleteHistory?: { mode: "trial" | "exam"; questionIds: string[] }
}

export function countTrialAnswers(history: readonly HistoryEntry[]) {
  const trial = history.filter(entry => entry.mode === "trial" && entry.selectedOption != null)
  return { answered: trial.length, correct: trial.filter(entry => entry.isCorrect).length }
}

export function applyPendingMutations(remote: UserProgress, mutations: SyncMutation[]): UserProgress {
  const acknowledged = new Set((remote as UserProgress & { _syncMutationIds?: string[] })._syncMutationIds ?? [])
  return mutations.filter(m => !m.mutationId || !acknowledged.has(m.mutationId)).reduce((current, mutation) => {
    const removed = mutation.deleteHistory ? new Set(mutation.deleteHistory.questionIds) : null
    const addedHistory = mutation.events?.history ?? []
    const addedExams = mutation.events?.examScores ?? []
    const historyIds = new Set(addedHistory.map(item => item.id))
    const examIds = new Set(addedExams.map(item => item.id))
    const addedTrial = countTrialAnswers(addedHistory.filter(entry => !current.history.some(existing => existing.id === entry.id)))
    const deletedTrial = countTrialAnswers(removed && mutation.deleteHistory?.mode === "trial"
      ? current.history.filter(entry => removed.has(entry.questionId)) : [])
    const trialStats = current.trialStats
      ? { answered: Math.max(0, current.trialStats.answered + addedTrial.answered - deletedTrial.answered),
          correct: Math.max(0, current.trialStats.correct + addedTrial.correct - deletedTrial.correct) }
      : undefined
    return {
      ...current,
      ...mutation.patch,
      trialStats,
      totalAnswered: current.totalAnswered + (mutation.increments?.totalAnswered ?? 0),
      totalCorrect: current.totalCorrect + (mutation.increments?.totalCorrect ?? 0),
      history: [...addedHistory, ...current.history.filter(item => !historyIds.has(item.id) && (!removed || item.mode !== mutation.deleteHistory?.mode || !removed.has(item.questionId)))],
      examScores: [...addedExams, ...current.examScores.filter(item => !examIds.has(item.id))],
    }
  }, remote)
}
