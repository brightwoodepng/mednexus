"use client"

import { countTrialAnswers } from "@/lib/progress-sync"
import { useState, useEffect, useMemo, useRef } from "react"
import { useApp } from "@/contexts/app-context"
import { useStudyMode } from "@/contexts/study-mode-context"
import { useTheme } from "@/contexts/theme-context"
import { useEconomy } from "@/contexts/economy-context"
import { useQuestions, type QuestionCatalogModule } from "@/contexts/questions-context"
import {
  getLiveModules,
  getDisciplinesForModule,
  getModuleQuestionCount,
  getQuestionsForModuleAndDiscipline,
  getWeakAreaQuestions,
  getDisciplineCoverage,
} from "@/lib/modules"
import {
  BookOpenIcon,
  GraduationCapIcon,
  ArrowRightIcon,
  ActivityIcon,
  LayersIcon,
  ChevronLeftIcon,
  AwardIcon,
  TimerIcon,
  StarIcon,
  ChevronDownIcon,
} from "@/components/icons"

interface QuizReadyConfig {
  module: string
  discipline: string | null
}

interface DashboardProps {
  onReadyForQuiz: (config: QuizReadyConfig) => void
  onQuickPractice: (module: string) => void
  onOpenModules: (module?: string) => void
  onOpenWeakAreas: () => void
  onOpenLiveAssessments: () => void
}

interface LiveAssessment {
  id: string
  title: string
  timeLimitMins: number
  questionCount: number
  status: string
}

function useLiveAssessments() {
  const [liveExams, setLiveExams] = useState<LiveAssessment[]>([])
  useEffect(() => {
    let cancelled = false
    async function check() {
      try {
        const res = await fetch("/api/assessments?page=1&pageSize=20")
        if (res.ok) {
          const data = await res.json()
          if (!cancelled) setLiveExams((data.assessments ?? []).filter((a: LiveAssessment) => a.status === "live"))
        }
      } catch {}
    }
    void check()
    return () => { cancelled = true }
  }, [])
  return liveExams
}

function useGreeting() {
  function compute() {
    const h = new Date().getHours()
    if (h >= 5 && h < 12) return "Good morning"
    if (h >= 12 && h < 17) return "Good afternoon"
    if (h >= 17 && h < 21) return "Good evening"
    return "Good night"
  }
  const [greeting, setGreeting] = useState(compute)
  useEffect(() => {
    function scheduleNext() {
      const now = new Date()
      const msToNextHour = (60 - now.getMinutes()) * 60_000 - now.getSeconds() * 1000 - now.getMilliseconds()
      return setTimeout(() => { setGreeting(compute()); scheduleNext() }, msToNextHour)
    }
    const t = scheduleNext()
    return () => clearTimeout(t)
  }, [])
  return greeting
}

const MOTIVATIONS = [
  "Every question builds your clinical edge.",
  "Knowledge is the best stethoscope.",
  "Commit to the process — excellence follows.",
  "The best clinicians never stop learning.",
  "Focus. Practice. Master.",
  "Sharpen your reasoning, one vignette at a time.",
  "Your future patients are counting on today's study.",
]

const CARD_PALETTES = [
  { ring: "hover:ring-rose-400/50",    icon: "bg-rose-100 text-rose-600",      bar: "#f43f5e" },
  { ring: "hover:ring-sky-400/50",     icon: "bg-sky-100 text-sky-600",         bar: "#0ea5e9" },
  { ring: "hover:ring-violet-400/50",  icon: "bg-violet-100 text-violet-600",   bar: "#8b5cf6" },
  { ring: "hover:ring-emerald-400/50", icon: "bg-emerald-100 text-emerald-600", bar: "#10b981" },
  { ring: "hover:ring-amber-400/50",   icon: "bg-amber-100 text-amber-600",     bar: "#f59e0b" },
  { ring: "hover:ring-fuchsia-400/50", icon: "bg-fuchsia-100 text-fuchsia-600", bar: "#d946ef" },
  { ring: "hover:ring-cyan-400/50",    icon: "bg-cyan-100 text-cyan-600",       bar: "#06b6d4" },
  { ring: "hover:ring-orange-400/50",  icon: "bg-orange-100 text-orange-600",   bar: "#f97316" },
]

export function Dashboard({ onReadyForQuiz, onQuickPractice, onOpenModules, onOpenWeakAreas, onOpenLiveAssessments }: DashboardProps) {
  const { user, progress } = useApp()
  const currentStreak = useEconomy().loginStreak ?? progress.streak
  const [statisticsMode, setStatisticsMode] = useState<"trial" | "exam">("trial")
  const swipeStart = useRef<{ x: number; y: number } | null>(null)
  const { isGlassEnabled } = useTheme()
  const { equippedCosmetics, dailyLoginReward, clearDailyLoginReward } = useEconomy()
  const { questionCount, isLoading: questionsLoading, catalog, catalogLoading, catalogError, reloadCatalog } = useQuestions()
  const greeting = useGreeting()
  const liveExams = useLiveAssessments()

  const firstName = user?.name?.split(" ")[0] ?? "Clinician"
  const motivation = MOTIVATIONS[new Date().getDate() % MOTIVATIONS.length]

  const { answered: trialAnswered, correct: trialCorrect } = progress.trialStats ?? countTrialAnswers(progress.history)
  const trialAccuracy = trialAnswered ? Math.round((trialCorrect / trialAnswered) * 100) : 0

  // Exam-only stats (from saved exam scores)
  const examScores = progress.examScores ?? []
  const examsTaken = examScores.length
  const avgExamScore = examsTaken
    ? Math.round(examScores.reduce((s, e) => s + e.score, 0) / examsTaken)
    : 0
  const bestExamScore = examsTaken ? Math.max(...examScores.map((e) => e.score)) : 0

  return (
    <div onTouchStart={event => { swipeStart.current = null; if ((event.target as Element).closest("button, a, input, select, textarea")) return; swipeStart.current = { x: event.touches[0].clientX, y: event.touches[0].clientY } }} onTouchEnd={event => { const start = swipeStart.current; swipeStart.current = null; if (!start || !event.changedTouches.length) return; const dx = event.changedTouches[0].clientX - start.x, dy = event.changedTouches[0].clientY - start.y; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) setStatisticsMode(dx < 0 ? "exam" : "trial") }} data-tutorial-anchor="mcq-home" className="mx-auto max-w-6xl space-y-5 sm:space-y-8">

      {!questionsLoading && questionCount === 0 && <section className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-6 text-center"><h2 className="text-lg font-bold">Question bank is currently empty</h2><p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">Practice questions are temporarily unavailable because the live question bank has been intentionally cleared. Please check back after an administrator publishes a reviewed bank.</p></section>}

      {/* Daily Login Reward Banner — shown once per new calendar day */}
      {dailyLoginReward && !dailyLoginReward.alreadyDone && dailyLoginReward.earned > 0 && (
        <div className="relative overflow-hidden rounded-2xl border border-amber-400/40 bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-4 shadow-lg sm:rounded-3xl sm:px-6 sm:py-5">
          <div className="pointer-events-none absolute -right-6 -top-6 h-28 w-28 rounded-full bg-white/[0.08]" />
          <div className="pointer-events-none absolute -bottom-8 right-28 h-20 w-20 rounded-full bg-white/[0.05]" />
          <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20 text-xl">
                {dailyLoginReward.newStreak >= 30 ? "🏆" : dailyLoginReward.newStreak >= 14 ? "🔥" : dailyLoginReward.newStreak >= 7 ? "⚡" : dailyLoginReward.newStreak >= 3 ? "🔥" : "📅"}
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-white/80">
                  {dailyLoginReward.milestoneName ? "Streak Milestone!" : "Daily Login"}
                </p>
                <p className="text-base font-bold text-white leading-snug">
                  {dailyLoginReward.milestoneName
                    ? `${dailyLoginReward.milestoneName} — you're on fire!`
                    : dailyLoginReward.newStreak === 1
                      ? "Welcome back!"
                      : `Day ${dailyLoginReward.newStreak} streak!`}
                </p>
                <p className="mt-0.5 text-xs text-white/75">
                  +{dailyLoginReward.earned} NP awarded
                  {dailyLoginReward.longestStreak > 1 && ` · All-time best: ${dailyLoginReward.longestStreak} days`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={clearDailyLoginReward}
              className="shrink-0 self-start rounded-xl bg-white/20 px-4 py-2 text-sm font-semibold text-white hover:bg-white/30 transition-colors sm:self-auto"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Live Assessment Banner */}
      {liveExams.length > 0 && (
        <div className="relative overflow-hidden rounded-2xl border border-emerald-400/40 bg-emerald-500 px-5 py-4 shadow-lg sm:rounded-3xl sm:px-6 sm:py-5">
          <div className="pointer-events-none absolute -right-6 -top-6 h-28 w-28 rounded-full bg-white/[0.07]" />
          <div className="pointer-events-none absolute -bottom-8 right-24 h-20 w-20 rounded-full bg-white/[0.05]" />
          <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white" />
                </span>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-white/80">Live Now</p>
                {liveExams.map((exam) => (
                  <p key={exam.id} className="text-base font-bold text-white leading-snug">{exam.title}</p>
                ))}
                <p className="mt-0.5 text-xs text-white/70">
                  {liveExams[0].questionCount} questions · {liveExams[0].timeLimitMins} min
                  {liveExams.length > 1 && ` · +${liveExams.length - 1} more`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenLiveAssessments}
              className="shrink-0 flex min-h-14 items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-bold text-emerald-700 shadow-sm hover:bg-white/90 transition-colors sm:min-h-0"
            >
              Join Now
              <ArrowRightIcon size={15} />
            </button>
          </div>
        </div>
      )}

      {/* Hero */}
      <div className="relative">
        {/* Banner card */}
        <div className="relative rounded-2xl bg-primary px-5 py-5 text-primary-foreground shadow-lg sm:rounded-3xl sm:px-8 sm:py-8 overflow-hidden">
          <div className="pointer-events-none absolute -right-8 -top-8 h-40 w-40 rounded-full bg-white/[0.07]" />
          <div className="pointer-events-none absolute -bottom-10 right-20 h-28 w-28 rounded-full bg-white/[0.04]" />
          <div className="pointer-events-none absolute bottom-4 left-1/2 h-16 w-16 rounded-full bg-white/[0.03]" />

          {/* Text */}
          <div className="relative flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-sm font-medium opacity-80">{greeting},</p>
              <h1 className="mt-0.5 text-3xl font-bold tracking-tight sm:text-4xl">{firstName} 👋</h1>
              <p className="mt-2 max-w-xs text-sm opacity-75 text-pretty">{motivation}</p>
            </div>
            {currentStreak > 0 && (
              <div className="hidden w-fit items-center gap-2 rounded-2xl bg-white/15 px-4 py-2.5 backdrop-blur-sm lg:flex lg:flex-col lg:items-center lg:text-center">
                <span className="text-2xl leading-none">🔥</span>
                <div>
                  <p className="text-xl font-bold leading-tight">{currentStreak}</p>
                  <p className="text-xs opacity-80">day streak</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <section aria-labelledby="dashboard-statistics" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="dashboard-statistics" className="text-sm font-semibold">Statistics</h2>
          <div role="group" aria-label="Statistics mode" className="inline-flex rounded-xl bg-muted p-1">
            {(["trial", "exam"] as const).map((mode) => (
              <button key={mode} type="button" aria-pressed={statisticsMode === mode} onClick={() => setStatisticsMode(mode)} className="min-h-9 rounded-lg px-3 text-xs font-semibold capitalize text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm">
                {mode}
              </button>
            ))}
          </div>
        </div>
        {statisticsMode === "trial" ? (
          <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
            <StatCard glass={isGlassEnabled} icon="📋" label="Answered" value={trialAnswered} sub="recorded Trial answers" color="bg-sky-50 text-sky-700 border-sky-200/80" />
            <StatCard glass={isGlassEnabled} icon="🎯" label="Accuracy" value={trialAnswered ? `${trialAccuracy}%` : "—"} sub={trialAnswered ? `${trialCorrect} correct` : "no data yet"} color="bg-emerald-50 text-emerald-700 border-emerald-200/80" />
            <StatCard glass={isGlassEnabled} icon="🚩" label="Flagged" value={progress.flaggedQuestionIds.length} sub="across study modes" color="bg-amber-50 text-amber-700 border-amber-200/80" />
            <StatCard glass={isGlassEnabled} icon="🔥" label="Study streak" value={`${progress.streak}d`} sub={progress.lastStudyDate ? `last: ${fmtDate(progress.lastStudyDate)}` : "start today!"} color="bg-rose-50 text-rose-700 border-rose-200/80" />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
            <StatCard glass={isGlassEnabled} icon="📝" label="Exams Taken" value={examsTaken} sub="exams" color="bg-sky-50 text-sky-700 border-sky-200/80" />
            <StatCard glass={isGlassEnabled} icon="🎯" label="Avg Score" value={examsTaken ? `${avgExamScore}%` : "—"} sub={examsTaken ? `across ${examsTaken} exam${examsTaken !== 1 ? "s" : ""}` : "no exams yet"} color="bg-emerald-50 text-emerald-700 border-emerald-200/80" />
            <StatCard glass={isGlassEnabled} icon="🏆" label="Best Score" value={examsTaken ? `${bestExamScore}%` : "—"} sub={examsTaken ? "personal best" : "no exams yet"} color="bg-amber-50 text-amber-700 border-amber-200/80" />
            <StatCard glass={isGlassEnabled} icon="🔥" label="Study streak" value={`${progress.streak}d`} sub={progress.lastStudyDate ? `last: ${fmtDate(progress.lastStudyDate)}` : "start today!"} color="bg-rose-50 text-rose-700 border-rose-200/80" />
          </div>
        )}
      </section>

      {/* Mode-specific content */}
      {catalogLoading && catalog.length === 0 && (
        <ModuleCatalogSkeleton />
      )}
      {catalogError && catalog.length === 0 && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 p-5 text-sm text-rose-800 dark:bg-rose-950/30 dark:text-rose-200" role="alert">
          Module catalog could not be loaded. <button type="button" className="font-semibold underline" onClick={() => void reloadCatalog()}>Try again</button>
        </div>
      )}
      <TrialDashboard catalog={catalog} onReadyForQuiz={onReadyForQuiz} onOpenModules={onOpenModules} onOpenWeakAreas={onOpenWeakAreas} />
      {catalog.some(module => module.count >= 5) && (
        <section aria-labelledby="quick-practice" className="rounded-2xl border border-primary/20 bg-primary/5 p-4 sm:p-5">
          <h2 id="quick-practice" className="mb-3 text-lg font-bold">Quick Practice</h2>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {catalog.filter(module => module.count >= 5).map(module => <li key={module.name}>
              <button type="button" onClick={() => onQuickPractice(module.name)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl bg-card px-3 text-left text-sm font-semibold hover:text-primary">
                <span>{module.name}</span><ArrowRightIcon size={15} />
              </button>
            </li>)}
          </ul>
        </section>
      )}


    </div>
  )
}

// ── Coverage List ─────────────────────────────────────────────────────────────
function ModuleCatalogSkeleton() {
  return (
    <section aria-label="Loading study modules" aria-busy="true">
      <div className="mb-3 h-6 w-36 animate-pulse rounded-lg bg-muted sm:mb-4" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
        {[0, 1].map((item) => (
          <div key={item} className="rounded-3xl border border-border bg-card p-5 shadow-sm">
            <div className="mb-4 h-11 w-11 animate-pulse rounded-xl bg-muted" />
            <div className="h-5 w-2/3 animate-pulse rounded-md bg-muted" />
            <div className="mt-2 h-4 w-1/3 animate-pulse rounded-md bg-muted" />
            <div className="mt-5 h-10 w-full animate-pulse rounded-xl bg-muted" />
          </div>
        ))}
      </div>
      <span className="sr-only">Loading module catalog…</span>
    </section>
  )
}

const COVERAGE_COLLAPSE_THRESHOLD = 8

function CoverageList({ coverage }: { coverage: Record<string, { attempted: number; total: number; correct: number }> }) {
  const [expanded, setExpanded] = useState(false)
  const entries = Object.entries(coverage)
    .filter(([, v]) => v.attempted > 0)
    .sort((a, b) => b[1].attempted - a[1].attempted)
  if (entries.length === 0) return null
  const visible = expanded ? entries : entries.slice(0, COVERAGE_COLLAPSE_THRESHOLD)
  const hidden = entries.length - COVERAGE_COLLAPSE_THRESHOLD

  return (
    <div>
      <ul className="divide-y divide-border">
        {visible.map(([disc, { attempted, total, correct }]) => {
          const pct = total > 0 ? Math.round((attempted / total) * 100) : 0
          const acc = attempted > 0 ? Math.round((correct / attempted) * 100) : 0
          const barColor = acc >= 80 ? "#10b981" : acc >= 60 ? "#0ea5e9" : "#f59e0b"
          return (
            <li key={disc} className="flex items-center gap-3 px-4 py-2.5">
              <p className="w-28 shrink-0 truncate text-sm font-medium">{disc}</p>
              <div className="flex-1 min-w-0">
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${pct}%`, background: barColor }}
                  />
                </div>
              </div>
              <span className="w-8 shrink-0 text-right text-[11px] font-semibold tabular-nums text-muted-foreground">
                {pct}%
              </span>
              <span className="w-14 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
                {acc}% acc
              </span>
            </li>
          )
        })}
      </ul>
      {entries.length > COVERAGE_COLLAPSE_THRESHOLD && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex w-full items-center justify-center gap-1.5 border-t border-border px-4 py-2.5 text-[11px] font-medium text-muted-foreground hover:bg-muted/40 hover:text-foreground transition-colors"
        >
          <ChevronDownIcon size={12} className={`transition-transform duration-200 ${expanded ? "rotate-180" : ""}`} />
          {expanded ? "Show less" : `${hidden} more discipline${hidden !== 1 ? "s" : ""}`}
        </button>
      )}
    </div>
  )
}

// ── Trial Dashboard ───────────────────────────────────────────────────────────
function TrialDashboard({
  catalog,
  onReadyForQuiz,
  onOpenModules,
  onOpenWeakAreas,
}: {
  catalog: QuestionCatalogModule[]
  onReadyForQuiz: (c: QuizReadyConfig) => void
  onOpenModules: (module?: string) => void
  onOpenWeakAreas: () => void
}) {
  const { progress } = useApp()
  const currentStreak = useEconomy().loginStreak ?? progress.streak

  const modules = catalog.map((module) => module.name)
  const weakAreaQuestions = getWeakAreaQuestions(progress.history)
  const weakAreaCount = weakAreaQuestions.length
  const favorites = progress.favoriteModules ?? []

  const starredModules = useMemo(() => {
    const fav = modules.filter((m) => favorites.includes(m))
    if (fav.length > 0) return fav
    return modules.slice(0, 6)
  }, [modules, favorites])

  return (
    <div className="space-y-6">
      {/* Study Modules */}
      <section>
        {/* Section header */}
        <div className="mb-4 flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <LayersIcon size={16} />
            </div>
            <h2 className="text-lg font-bold tracking-tight">Study Modules</h2>
          </div>
          <button
            type="button"
            onClick={() => onOpenModules()}
            className="ml-auto text-xs font-medium text-primary hover:underline flex items-center gap-1"
          >
            View all
            <ArrowRightIcon size={12} />
          </button>
        </div>

        {/* Weak Areas card */}
        {weakAreaCount > 0 && (
          <div className="mb-3">
            <button
              type="button"
              onClick={onOpenWeakAreas}
              className="group relative w-full overflow-hidden rounded-2xl border-2 border-rose-300/50 bg-rose-50/60 p-5 text-left shadow-sm transition-all hover:border-rose-400/70 hover:shadow-md hover:ring-2 hover:ring-rose-300/40 active:scale-[0.99] dark:border-rose-800/40 dark:bg-rose-900/20"
            >
              <div className="pointer-events-none absolute left-0 right-0 top-0 h-1 bg-rose-400/60" />
              <div className="flex items-start justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-500 text-white shadow-sm">
                  <ActivityIcon size={22} />
                </div>
                <span className="rounded-full bg-rose-100 px-2.5 py-1 text-[11px] font-bold text-rose-700 dark:bg-rose-900/40 dark:text-rose-400">
                  {weakAreaCount} to review
                </span>
              </div>
              <h3 className="mt-3 font-bold text-foreground">Weak Areas</h3>
              <p className="mt-0.5 text-sm text-muted-foreground">Questions you've struggled with most</p>
            </button>
          </div>
        )}

        {/* Module grid — starred/recent preview */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
          {starredModules.map((mod) => (
            <ModuleCard
              key={mod}
              mod={mod}
              catalogModule={catalog.find((entry) => entry.name === mod)!}
              paletteIndex={modules.indexOf(mod) % CARD_PALETTES.length}
              isFav={favorites.includes(mod)}
              onOpen={() => onOpenModules(mod)}
            />
          ))}
        </div>

        {modules.length > starredModules.length && (
          <button
            type="button"
            onClick={() => onOpenModules()}
            className="mt-3 w-full rounded-xl border border-border py-2.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            View all {modules.length} modules
          </button>
        )}
      </section>
    </div>
  )
}

// ── Module Card ───────────────────────────────────────────────────────────────
function ModuleCard({
  mod,
  catalogModule,
  paletteIndex,
  isFav,
  onOpen,
}: {
  mod: string
  catalogModule: QuestionCatalogModule
  paletteIndex: number
  isFav: boolean
  onOpen: () => void
}) {
  const { toggleFavoriteModule } = useApp()
  const palette = CARD_PALETTES[paletteIndex]
  const total = catalogModule.count
  const disciplines = catalogModule.disciplines

  return (
    <div className={`group relative overflow-hidden rounded-3xl border border-border bg-card shadow-sm ring-0 transition-all hover:shadow-md hover:ring-2 active:scale-[0.98] ${palette.ring}`}>
      {/* Color top bar */}
      <div className="pointer-events-none absolute left-0 right-0 top-0 h-1 opacity-80" style={{ background: palette.bar }} />

      <div className="p-5">
        <div className="mb-3 mt-1 flex items-start justify-between gap-2">
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${palette.icon}`}>
            <LayersIcon size={18} />
          </div>
          {/* Star button — always visible */}
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); toggleFavoriteModule(mod) }}
            aria-label={isFav ? "Unstar module" : "Star module"}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-all ${
              isFav
                ? "text-amber-400 hover:text-amber-500"
                : "text-muted-foreground/30 hover:text-amber-400"
            }`}
          >
            <StarIcon
              size={16}
              className={isFav ? "fill-amber-400 drop-shadow-sm" : ""}
            />
          </button>
        </div>

        <h3 className="font-bold text-foreground leading-snug">{mod}</h3>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {disciplines.length} discipline{disciplines.length !== 1 ? "s" : ""} · {total}Q
        </p>

        {/* Open button */}
        <button
          type="button"
          onClick={onOpen}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold transition-all"
          style={{
            background: `${palette.bar}18`,
            color: palette.bar,
          }}
        >
          Open Module
          <ArrowRightIcon size={13} className="transition-transform group-hover:translate-x-0.5" />
        </button>
      </div>
    </div>
  )
}

// ── Discipline View ───────────────────────────────────────────────────────────
function DisciplineView({
  module,
  coverage,
  onBack,
  onSelectDiscipline,
}: {
  module: string
  coverage: Record<string, { attempted: number; total: number; correct: number }>
  onBack: () => void
  onSelectDiscipline: (discipline: string | null) => void
}) {
  const disciplines = getDisciplinesForModule(module)
  const totalInModule = getModuleQuestionCount(module)
  const modIndex = getLiveModules().indexOf(module) % CARD_PALETTES.length
  const palette = CARD_PALETTES[modIndex]

  return (
    <div className="space-y-6">
      {/* Back + module header */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted transition-colors"
        >
          <ChevronLeftIcon size={15} />
          Back
        </button>
        <div className="min-w-0">
          <h2 className="truncate text-xl font-bold tracking-tight">{module}</h2>
          <p className="text-sm text-muted-foreground">{totalInModule} questions · {disciplines.length} disciplines</p>
        </div>
      </div>

      {/* Discipline grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
        {/* All disciplines card */}
        <button
          type="button"
          onClick={() => onSelectDiscipline(null)}
          className="group relative overflow-hidden rounded-3xl border-2 border-primary/25 bg-primary/8 p-5 text-left shadow-sm ring-0 transition-all hover:border-primary/50 hover:shadow-md hover:ring-2 hover:ring-primary/30 active:scale-[0.98]"
        >
          <div className="mb-4 flex items-start justify-between">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <GraduationCapIcon size={22} />
            </div>
            <ArrowRightIcon size={18} className="mt-0.5 text-primary opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100" />
          </div>
          <h3 className="font-bold text-foreground">All Disciplines</h3>
          <p className="mt-0.5 text-sm text-muted-foreground">{totalInModule} questions · all topics</p>
        </button>

        {disciplines.map((disc, i) => {
          const dPalette = CARD_PALETTES[i % CARD_PALETTES.length]
          const cov = coverage[disc]
          const pct = cov ? Math.round((cov.attempted / cov.total) * 100) : 0
          return (
            <button
              key={disc}
              type="button"
              onClick={() => onSelectDiscipline(disc)}
              className={`group relative overflow-hidden rounded-3xl border border-border bg-card p-5 text-left shadow-sm ring-0 transition-all hover:border-border hover:shadow-md hover:ring-2 active:scale-[0.98] ${dPalette.ring}`}
            >
              <div className="pointer-events-none absolute left-0 right-0 top-0 h-1 opacity-70" style={{ background: dPalette.bar }} />
              <div className="mb-4 mt-1 flex items-start justify-between">
                <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${dPalette.icon}`}>
                  <BookOpenIcon size={20} />
                </div>
                <ArrowRightIcon size={18} className="mt-0.5 text-muted-foreground opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100" />
              </div>
              <h3 className="font-bold text-foreground">{disc}</h3>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {getQuestionsForModuleAndDiscipline(module, disc).length} questions
              </p>
              <div className="mt-3 h-1 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {pct > 0 ? `${pct}% Completed` : "Not started"}
              </p>
            </button>
          )
        })}
      </div>
    </div>
  )
}

// ── Exam Dashboard ────────────────────────────────────────────────────────────
function ExamDashboard({
  catalog,
  onReadyForQuiz,
  onOpenModules,
}: {
  catalog: QuestionCatalogModule[]
  onReadyForQuiz: (c: QuizReadyConfig) => void
  onOpenModules: (module?: string) => void
}) {
  const { progress } = useApp()
  const currentStreak = useEconomy().loginStreak ?? progress.streak
  const modules = catalog.map((module) => module.name)
  const examScores = (progress.examScores ?? []).slice(0, 5)

  return (
    <div className="space-y-8">
      {examScores.length > 0 && (
        <section>
          <div className="mb-4 flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500 text-white">
              <AwardIcon size={16} />
            </div>
            <h2 className="text-lg font-bold tracking-tight">Recent Exam Scores</h2>
          </div>
          <div className="overflow-hidden rounded-2xl border border-border">
            {examScores.map((s, i) => (
              <div key={s.id} className={`flex items-center gap-4 px-4 py-3 ${i !== 0 ? "border-t border-border/60" : ""}`}>
                <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold ${s.score >= 85 ? "bg-emerald-100 text-emerald-700" : s.score >= 70 ? "bg-sky-100 text-sky-700" : s.score >= 50 ? "bg-amber-100 text-amber-700" : "bg-rose-100 text-rose-700"}`}>
                  {s.score}%
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{s.moduleName}</p>
                  {s.discipline && <p className="truncate text-xs text-muted-foreground">{s.discipline}</p>}
                  <p className="text-xs text-muted-foreground">{s.correct}/{s.total} correct · {fmtMs(s.timeTakenMs)}</p>
                </div>
                <p className="shrink-0 text-xs text-muted-foreground">{fmtDate(s.date.slice(0, 10))}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Module grid for exam */}
      <section>
        <div className="mb-4 flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500 text-white">
            <TimerIcon size={16} />
          </div>
          <h2 className="text-lg font-bold tracking-tight">Mock Exam Modules</h2>
          <button
            type="button"
            onClick={() => onOpenModules()}
            className="ml-auto text-xs font-medium text-primary hover:underline flex items-center gap-1"
          >
            View all
            <ArrowRightIcon size={12} />
          </button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
          {modules.map((mod, i) => {
            const palette = CARD_PALETTES[i % CARD_PALETTES.length]
            const total = catalog[i].count
            return (
              <button
                key={mod}
                type="button"
                onClick={() => onReadyForQuiz({ module: mod, discipline: null })}
                className={`group relative overflow-hidden rounded-2xl border border-border bg-card p-5 text-left shadow-sm ring-0 transition-all hover:shadow-md hover:ring-2 active:scale-[0.98] ${palette.ring}`}
              >
                <div className="pointer-events-none absolute left-0 right-0 top-0 h-1 opacity-70" style={{ background: palette.bar }} />
                <div className="mb-3 mt-1 flex items-start justify-between">
                  <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${palette.icon}`}>
                    <TimerIcon size={18} />
                  </div>
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:border-amber-800/40 dark:bg-amber-900/20 dark:text-amber-400">
                    Timed
                  </span>
                </div>
                <h3 className="font-bold text-foreground">{mod}</h3>
                <p className="mt-0.5 text-sm text-muted-foreground">{total}Q · 90s per question</p>
                <div className="mt-4 flex items-center gap-1.5 text-xs font-medium" style={{ color: palette.bar }}>
                  Start Exam
                  <ArrowRightIcon size={12} className="transition-transform group-hover:translate-x-0.5" />
                </div>
              </button>
            )
          })}
        </div>
      </section>

    </div>
  )
}

// ── Sub-components ────────────────────────────────────────────────────────────
function StatCard({ glass, icon, label, value, sub, color }: { glass: boolean; icon: string; label: string; value: string | number; sub: string; color: string }) {
  return (
    <div className={`flex flex-col gap-1 rounded-3xl p-4 sm:p-5 ${glass ? "glass-card" : "border bg-card shadow-sm"}`}>
      <div className="flex items-center justify-between">
        <span className="text-xl">{icon}</span>
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide border ${color}`}>{label}</span>
      </div>
      <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight">{value}</p>
      <p className="text-xs text-muted-foreground">{sub}</p>
    </div>
  )
}

function fmtDate(iso: string) {
  const d = new Date(iso)
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

function fmtMs(ms: number) {
  if (!ms) return "—"
  const mins = Math.floor(ms / 60_000)
  const secs = Math.floor((ms % 60_000) / 1000)
  if (mins === 0) return `${secs}s`
  return `${mins}m ${secs}s`
}
