"use client"

import { useApp } from "@/contexts/app-context"
import { useEconomy } from "@/contexts/economy-context"
import { quizRewardKey } from "@/lib/queued-quiz-rewards"
import { useState } from "react"
import type { BlockResult, Question, QuizMode } from "@/lib/types"
import { CheckIcon, XIcon, EyeOffIcon, RotateCcwIcon, LayoutDashboardIcon } from "@/components/icons"
import { TrialReviewPanel } from "@/components/trial-review-panel"
import { Coins, Shuffle, Sparkles } from "lucide-react"

interface ResultsScreenProps {
  result: BlockResult
  moduleName: string
  mode?: QuizMode
  questions?: Question[]
  answers?: Record<string, string | string[] | null>
  earnedNP?: number
  earnedXP?: number
  payoutError?: string
  rewardAttemptId?: string
  onReturn: () => void
  onRetry: () => void
  onShuffle?: () => void
}

export function ResultsScreen({ result, moduleName, mode, questions, answers, earnedNP: initialNP, earnedXP: initialXP, payoutError, rewardAttemptId, onReturn, onRetry, onShuffle }: ResultsScreenProps) {
  const [showReview, setShowReview] = useState(false)
  const { user } = useApp()
  const { lastQuizReward } = useEconomy()
  const receipt = rewardAttemptId && lastQuizReward?.uid === user?.uid && lastQuizReward?.attemptId === rewardAttemptId
    ? lastQuizReward : null
  const earnedNP = receipt?.payout?.earned ?? initialNP
  const earnedXP = receipt?.payout?.xpEarned ?? initialXP
  let pending = false
  if (!receipt && user && rewardAttemptId) {
    try { pending = Boolean(localStorage.getItem(quizRewardKey(user.uid, rewardAttemptId))) } catch {}
  }
  const rewardError = payoutError ?? (receipt && !receipt.payout ? "NP and XP could not be verified." : undefined)
  const canReview = mode === "trial" && questions && questions.length > 0 && answers

  return (
    <>
      {/* Full-screen answer review — trial mode only */}
      {showReview && canReview && (
        <TrialReviewPanel
          questions={questions}
          answers={answers}
          onBack={() => setShowReview(false)}
        />
      )}

      <div className="mx-auto flex max-w-2xl flex-col items-center">
        <section className="mb-4 w-full rounded-2xl border border-border bg-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-xl font-bold tracking-tight">{mode === "exam" ? "Exam results" : "Trial results"}</h1>
              <p className="mt-1 break-words text-sm text-muted-foreground">{moduleName}</p>
            </div>
            <p className="text-3xl font-bold tabular-nums text-primary">{result.percentage}%</p>
          </div>
          {(earnedNP !== undefined || earnedXP !== undefined) && (
            <div aria-label="Rewards verified" className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
              {earnedNP !== undefined && <span aria-label="Verified Nexus Points" className="inline-flex items-center gap-2 rounded-lg bg-primary/10 px-3 py-1.5 text-sm font-semibold text-primary"><Coins size={16} />{earnedNP.toLocaleString()} NP</span>}
              {earnedXP !== undefined && <span aria-label="Verified Experience" className="inline-flex items-center gap-2 rounded-lg bg-violet-500/10 px-3 py-1.5 text-sm font-semibold text-violet-700 dark:text-violet-300"><Sparkles size={16} />{earnedXP.toLocaleString()} XP</span>}
            </div>
          )}
          {pending && <p role="status" className="mt-3 text-sm text-muted-foreground">NP and XP will sync automatically when you’re online.</p>}
          {rewardError && <p role="alert" aria-label="NP credit was not confirmed" className="mt-3 text-sm text-amber-700 dark:text-amber-300">{rewardError}</p>}
        </section>

        {/* Raw numbers */}
        <div className="mb-8 grid w-full grid-cols-3 gap-4">
          <StatCard label="Correct" value={result.correct} icon={<CheckIcon size={18} />} accent="text-success" />
          <StatCard label="Incorrect" value={result.incorrect} icon={<XIcon size={18} />} accent="text-destructive" />
          <StatCard label="Omitted" value={result.omitted} icon={<EyeOffIcon size={18} />} accent="text-muted-foreground" />
        </div>

        {/* Review Answers — trial mode only */}
        {canReview && (
          <button
            type="button"
            onClick={() => setShowReview(true)}
            className="mb-4 flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-4 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-muted active:scale-[0.99]"
          >
            <span className="flex items-center gap-2">
              <span className="text-base">📋</span>
              Review Answers
              <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">
                {questions.length}
              </span>
            </span>
            <span className="text-muted-foreground">›</span>
          </button>
        )}

        {/* Actions */}
        <div className="grid w-full gap-2 sm:grid-cols-2">
          {onShuffle && (
            <button type="button" onClick={onShuffle} className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 sm:col-span-2">
              <Shuffle size={18} /> Shuffle new questions
            </button>
          )}
          <button
            type="button"
            onClick={onRetry}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm font-medium transition-colors hover:bg-muted"
          >
            <RotateCcwIcon size={18} />
            Retry Block
          </button>
          <button
            type="button"
            onClick={onReturn}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm font-semibold hover:bg-muted"
          >
            <LayoutDashboardIcon size={18} />
            Return to Dashboard
          </button>
        </div>
      </div>
    </>
  )
}

function StatCard({
  label,
  value,
  icon,
  accent,
}: {
  label: string
  value: number
  icon: React.ReactNode
  accent: string
}) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-border bg-card p-4 shadow-sm">
      <span className={`mb-2 inline-flex rounded-lg bg-muted p-2 ${accent}`}>{icon}</span>
      <span className="text-2xl font-semibold tabular-nums">{value}</span>
      <span className="mt-0.5 text-xs font-medium text-muted-foreground">{label}</span>
    </div>
  )
}
