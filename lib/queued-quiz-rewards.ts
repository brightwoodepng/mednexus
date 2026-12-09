import type { QuizMode } from "@/lib/types"

export type QueuedQuizReward = {
  attemptId: string
  mode: QuizMode
  sessionId?: string
  orderedAnswers: Array<{ questionId: string; answer: string | string[] | null }>
  finishedAt: string
}

export const quizRewardPrefix = (uid: string) => `mednexus:quiz-reward:${encodeURIComponent(uid)}:`
export const quizRewardKey = (uid: string, attemptId: string) => quizRewardPrefix(uid) + attemptId

export class QuizRewardRequestError extends Error {
  constructor(readonly status: number) { super(`Quiz reward request failed (${status})`) }
}

export async function settleQuizReward(
  attempt: QueuedQuizReward,
  request: <T>(path: string, method: string, body: object) => Promise<T>,
) {
  const questionIds = attempt.orderedAnswers.map(entry => entry.questionId)
  const sessionId = attempt.sessionId ?? (await request<{ sessionId: string }>("/api/economy/session", "POST", {
    mode: attempt.mode, questionIds, clientAttemptId: attempt.attemptId,
  })).sessionId
  await request("/api/economy/session", "PATCH", {
    sessionId,
    answers: Object.fromEntries(attempt.orderedAnswers.map(entry => [entry.questionId, entry.answer])),
    orderedAnswers: attempt.orderedAnswers,
    resultMeta: {
      completionReason: "pool_completed",
      clientRoundStartedAt: new Date(Number(attempt.attemptId)).toISOString(),
      clientRoundFinishedAt: attempt.finishedAt,
      selectedQuestionCount: questionIds.length,
      answeredQuestionCount: questionIds.length,
    },
  })
  return request<import("@/contexts/economy-context").PayoutResponse>("/api/economy/payout", "POST", { sessionId })
}
