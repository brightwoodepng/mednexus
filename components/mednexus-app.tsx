"use client"

import { useState, useCallback, useEffect, useRef } from "react"
import { learnerHomeScreen, learnerScreenFromUrl, learnerScreenUrl, studyHubFromUrl } from "@/lib/admin-hub-routing"
import { useApp } from "@/contexts/app-context"
import { useStudyMode } from "@/contexts/study-mode-context"
import { useQuestions } from "@/contexts/questions-context"
import { buildCocktail, getQuestionsForModuleAndDiscipline, getWeakAreaQuestions } from "@/lib/modules"
import { sortByUrgency } from "@/lib/srs"
import type { Screen } from "@/lib/view"
import type { QuizMode, BlockResult, HistoryEntry, Question, ExamScore, TheoryStudyMode } from "@/lib/types"
import { AuthScreen } from "@/components/auth-screen"
import { DashboardNotification } from "@/components/dashboard-notification"
import { Dashboard } from "@/components/dashboard"
import { ReviewWorkspace } from "@/components/review-workspace"
import { ModuleLibrary } from "@/components/module-library"
import { Modal } from "@/components/ui/modal"
import { parseReviewSession, type ReviewSession } from "@/lib/review-session"
import { QuantityModal } from "@/components/quantity-modal"
import { QuizSimulator } from "@/components/quiz-simulator"
import { ResultsScreen } from "@/components/results-screen"
import { DashboardCosmetics } from "@/components/dashboard-cosmetics"
import { DashboardGames } from "@/components/dashboard-games"
import type { FeaturedGameId } from "@/lib/daily-games"
import { AppearanceModal } from "@/components/appearance-modal"
import { LiveAssessmentsScreen } from "@/components/live-assessments-screen"
import { LeaderboardScreen } from "@/components/leaderboard-screen"
import { ProfileHistory } from "@/components/profile-history"
import { WeakAreasScreen } from "@/components/weak-areas-screen"
import { GameMode } from "@/components/game-mode"
import { NexusStoreHub, NexusStoreSupplyPage, NexusStoreVaultPage, NexusStoreCosmeticsPage } from "@/components/game-store-modal"
import { UniversalImporter } from "@/components/universal-importer"
import { loadActiveRoomSession } from "@/lib/multiplayer-session"
import { loadSoloGameSession } from "@/lib/solo-game-session"
import {
  StethoscopeIcon,
  PaletteIcon,
  ZapIcon,
  TimerIcon,
  XIcon,
  HeartIcon,
  SearchIcon,
  TrophyIcon,
  StoreIcon,
} from "@/components/icons"
import { useApplicationShell } from "@/components/authenticated-application-shell"
import type { StudyHubId } from "@/components/study-hub-switcher"
import { LearnerWorkspaceShell } from "@/components/learner-workspace-shell"
import { TheoryVault } from "@/components/theory-vault"
import { TutorialProvider } from "@/components/onboarding"
import { abortTheoryDashboardPreload, getRecentTheoryDashboard, preloadTheoryDashboard } from "@/lib/theory-dashboard-client"
import { clearPersistedTheoryQuestion } from "@/lib/theory-navigation"
import { academicOfflineOwner, loadTrialQuestionSnapshot, saveTrialQuestionSnapshot } from "@/lib/offline-storage"
import { checkpointQuizSession, clearQuizSession, createQuizSession, loadQuizSession, restoreQuizSession, saveQuizSession, type QuizSession } from "@/lib/quiz-session"

interface PendingQuiz {
  questions: Question[]
  moduleName: string
  discipline: string | null
  setupModule: string
  quick?: boolean
}

interface ActiveQuiz {
  questions: Question[]
  moduleName: string
  discipline: string | null
  mode: QuizMode
  startedAt: number
  setupModule: string
  gamificationEnabled: boolean
  lockAnswers: boolean
  session: QuizSession
}

const ONLINE_ONLY_SCREENS = new Set<Screen>(["live-assessments", "game", "store", "store-supply", "store-cosmetics", "store-vault", "leaderboard"])

// ── Credits Modal ─────────────────────────────────────────────────────────────
function CreditsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button type="button" aria-label="Close" onClick={onClose} className="glass-modal-overlay absolute inset-0 bg-foreground/40 backdrop-blur-sm" />
      <div className="glass-modal relative w-full max-w-sm overflow-hidden rounded-3xl border border-border bg-card shadow-2xl">

        {/* ── Header — left-aligned, teal background ── */}
        <div className="relative flex items-center gap-4 bg-primary px-5 py-5 text-primary-foreground">
          <div className="pointer-events-none absolute -right-6 -top-6 h-28 w-28 rounded-full bg-white/10" />
          <div className="pointer-events-none absolute -left-6 bottom-0 h-20 w-20 rounded-full bg-white/8" />
          <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white/20 shadow-lg">
            <StethoscopeIcon size={28} />
          </div>
          <div className="relative min-w-0">
            <h2 className="text-xl font-bold tracking-tight text-white">MedNexus</h2>
            <p className="text-xs" style={{ color: "rgba(255,255,255,0.7)" }}>Medical Study Platform</p>
          </div>
          <button type="button" onClick={onClose} className="absolute right-4 top-4 rounded-lg p-1.5 text-primary-foreground/70 hover:bg-white/15 transition-colors">
            <XIcon size={18} />
          </button>
        </div>

        <div className="space-y-4 px-5 py-5">

          {/* ── Creator Card ── */}
          <div className="flex items-center gap-3 rounded-2xl border border-border bg-muted/40 px-4 py-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground font-bold text-base shadow-sm">
              B
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground">Britechinc</p>
              <p className="text-xs text-muted-foreground">Built by a medical student, for medical students</p>
            </div>
          </div>

          {/* ── Contact Section ── */}
          <div className="space-y-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">Contact</p>

            {/* General WhatsApp Card */}
            <a
              href="https://wa.me/233543982307"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 rounded-2xl border border-[#a8d5b5] bg-[#e6f4ea] px-4 py-3 transition-opacity hover:opacity-80"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#c8e6c9]">
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5 text-[#1b5e20]">
                  <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#1b5e20]">Chat on WhatsApp</p>
                <p className="text-xs text-[#1b5e20]">For support contact admin</p>
              </div>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0 text-[#1b5e20]">
                <path d="M7 17L17 7M17 7H7M17 7v10" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </a>

            {/* Support & Donations Card */}
            <a
              href="https://wa.me/233543982307?text=Hi%20Britechinc,%20I%20want%20to%20support%20MedNexus"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-start gap-3 rounded-2xl border border-[#d4aa87] bg-[#fdf0e4] px-4 py-3 transition-opacity hover:opacity-80"
            >
              <HeartIcon size={16} className="mt-0.5 shrink-0 text-[#5c3317]" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#5c3317]">Support &amp; Donations</p>
                <p className="mt-0.5 text-xs leading-relaxed text-[#5c3317]">
                  Contributions help keep MedNexus growing. Reach out on WhatsApp to donate or collaborate.
                </p>
              </div>
            </a>
          </div>

          {/* ── Action Button ── */}
          <button type="button" onClick={onClose} className="w-full rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90">
            Continue Studying 📚
          </button>

          {/* ── Metadata & Legal Footer ── */}
          <p className="text-center text-[10px] text-muted-foreground">
            Version 1.0.0 • Privacy Policy •{" "}
            <a
              href="https://wa.me/233543982307?text=Hi%20Britechinc,%20I%20found%20a%20bug%20or%20I%20am%20experiencing%20some%20difficulty%20using%20MedNexus:%20"
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2 hover:text-foreground transition-colors"
            >
              Report an Issue
            </a>
          </p>
        </div>
      </div>
    </div>
  )
}

// ── Force Password Update Screen ──────────────────────────────────────────────
function ForcePasswordUpdate() {
  const { updatePassword, signOutUser, user } = useApp()
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [showPw, setShowPw] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  function EyeIcon({ open }: { open: boolean }) {
    return open ? (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" /><circle cx="12" cy="12" r="3" />
      </svg>
    ) : (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
        <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
        <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
        <path d="m2 2 20 20" />
      </svg>
    )
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (password !== confirm) { setError("Passwords do not match"); return }
    if (password.length < 6) { setError("Password must be at least 6 characters"); return }
    setLoading(true)
    setError("")
    const result = await updatePassword(password)
    setLoading(false)
    if (!result.ok) setError(result.error ?? "Failed to update password")
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-5 py-12">
      <div className="w-full max-w-sm sm:max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-600">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" width={32} height={32}>
              <rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
            </svg>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Set New Password</h1>
          <p className="mt-2 text-sm text-muted-foreground max-w-xs">
            Hi {user?.name?.split(" ")[0]}! You logged in with a one-time password. Please create a permanent password to continue.
          </p>
        </div>

        <div className="rounded-3xl border border-border bg-card p-7 shadow-2xl">
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-muted-foreground">New Password</label>
              <div className="relative">
                <input
                  type={showPw ? "text" : "password"}
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setError("") }}
                  placeholder="Min. 6 characters"
                  autoFocus
                  className="w-full rounded-xl border border-input bg-background px-4 py-3 pr-11 text-sm outline-none transition-colors focus:border-ring focus:ring-2 focus:ring-ring/30"
                />
                <button type="button" onClick={() => setShowPw((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  <EyeIcon open={showPw} />
                </button>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-muted-foreground">Confirm Password</label>
              <input
                type={showPw ? "text" : "password"}
                value={confirm}
                onChange={(e) => { setConfirm(e.target.value); setError("") }}
                placeholder="Re-enter password"
                className="w-full rounded-xl border border-input bg-background px-4 py-3 text-sm outline-none transition-colors focus:border-ring focus:ring-2 focus:ring-ring/30"
              />
            </div>
            {error && (
              <div className="flex items-start gap-2 rounded-xl bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" width={15} height={15} className="mt-0.5 shrink-0">
                  <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>
                </svg>
                {error}
              </div>
            )}
            <button
              type="submit"
              disabled={loading || !password || !confirm}
              className="mt-1 flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3.5 text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {loading ? "Saving…" : "Set Password & Enter MedNexus"}
            </button>
          </form>
          <button type="button" onClick={signOutUser} className="mt-4 w-full text-center text-xs text-muted-foreground hover:text-foreground transition-colors">
            Sign out instead
          </button>
        </div>
      </div>
    </div>
  )
}

function WhatsAppButton({ label }: { label: string }) {
  return (
    <a
      href="https://wa.me/233543982307"
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#25D366] py-3.5 text-sm font-semibold text-white shadow-md transition-opacity hover:opacity-90"
    >
      <svg viewBox="0 0 24 24" fill="currentColor" width={18} height={18}>
        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
      </svg>
      {label}
    </a>
  )
}

// ── Pending Approval Screen ───────────────────────────────────────────────────
function PendingApprovalScreen() {
  const { signOutUser, user } = useApp()
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-5 py-12">
      <div className="w-full max-w-sm sm:max-w-md text-center">
        <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-3xl bg-amber-500/15 text-amber-600">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" width={38} height={38}>
            <circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>
          </svg>
        </div>
        <h1 className="mb-2 text-2xl font-bold tracking-tight">Account Pending</h1>
        <p className="mb-1 text-sm text-muted-foreground">
          Hi <span className="font-semibold text-foreground">{user?.name}</span>, your account is awaiting admin approval.
        </p>
        <p className="mb-8 text-sm text-muted-foreground">
          Your index number didn't match the expected format, so an admin needs to verify your details manually.
        </p>
        <WhatsAppButton label="Contact Admin on WhatsApp" />
        <button type="button" onClick={signOutUser} className="mt-4 w-full text-center text-xs text-muted-foreground hover:text-foreground transition-colors">
          Sign out
        </button>
      </div>
    </div>
  )
}

// ── Rejected Screen ───────────────────────────────────────────────────────────
function RejectedScreen() {
  const { signOutUser, user } = useApp()
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-5 py-12">
      <div className="w-full max-w-sm sm:max-w-md text-center">
        <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-3xl bg-destructive/10 text-destructive">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" width={38} height={38}>
            <circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>
          </svg>
        </div>
        <h1 className="mb-2 text-2xl font-bold tracking-tight">Account Rejected</h1>
        <p className="mb-1 text-sm text-muted-foreground">
          Hi <span className="font-semibold text-foreground">{user?.name}</span>, your account registration was not approved.
        </p>
        <p className="mb-8 text-sm text-muted-foreground">
          Please contact the admin for more information or to appeal this decision.
        </p>
        <WhatsAppButton label="Contact Admin on WhatsApp" />
        <button type="button" onClick={signOutUser} className="mt-4 w-full text-center text-xs text-muted-foreground hover:text-foreground transition-colors">
          Sign out
        </button>
      </div>
    </div>
  )
}

// ── Study Mode Toggle ─────────────────────────────────────────────────────────
function TheoryStudyModeToggle({ mode, onChange }: { mode: TheoryStudyMode; onChange: (mode: TheoryStudyMode) => void }) {
  return <div role="group" aria-label="Theory study mode" className="grid grid-cols-2 rounded-xl border-2 border-primary/25 bg-muted/60 p-1 md:hidden">
    <button type="button" aria-pressed={mode === "review"} onClick={() => onChange("review")} className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors ${mode === "review" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground"}`}>Review</button>
    <button type="button" aria-pressed={mode === "practice"} onClick={() => onChange("practice")} className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors ${mode === "practice" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground"}`}>Practice</button>
  </div>
}

const MCQ_HEADER_TITLES: Partial<Record<Screen, string>> = {
  modules: "Module library",
  review: "Review",
  leaderboard: "Rankings",
  "live-assessments": "Live Assessments",
  game: "Game Mode",
  store: "Nexus Store",
  "store-supply": "Nexus Store",
  "store-cosmetics": "Nexus Store",
  "store-vault": "Nexus Store",
}

function WorkspaceHeaderTitle({ title, screen }: { title: string; screen: Screen }) {
  if (screen === "game") return <span className="flex min-w-0 items-center gap-2 md:hidden"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-500 text-base shadow-sm" aria-hidden>🎮</span><span className="truncate bg-gradient-to-r from-violet-600 via-fuchsia-500 to-cyan-500 bg-clip-text text-lg font-black tracking-tight text-transparent">Game Mode</span></span>
  if (screen.startsWith("store")) return <span className="flex min-w-0 items-center gap-2 md:hidden"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-600 dark:text-violet-300"><StoreIcon size={18}/></span><span className="truncate text-lg font-black tracking-tight text-foreground">Nexus Store</span></span>
  return <span className="flex min-w-0 items-center gap-2 md:hidden"><span className="truncate text-lg font-black tracking-tight text-foreground">{title}</span></span>
}

// ── Welcome Modal ─────────────────────────────────────────────────────────────
function WelcomeModal({ name, onClose }: { name: string; onClose: () => void }) {
  return (
    <div
      className="glass-modal-overlay fixed inset-0 z-[70] flex items-center justify-center bg-foreground/30 px-3 backdrop-blur-sm sm:px-4"
      style={{
        paddingTop: "max(0.75rem, env(safe-area-inset-top, 0px))",
        paddingBottom: "max(0.75rem, env(safe-area-inset-bottom, 0px))",
      }}
    >
      <div className="glass-modal max-h-[calc(100dvh-1.5rem)] w-full max-w-sm overflow-y-auto rounded-3xl border border-border bg-card shadow-2xl sm:max-h-[calc(100dvh-2rem)]">
        <div className="bg-primary px-6 pt-8 pb-10 flex flex-col items-center text-center">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-white/20">
            <svg viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" width={32} height={32}>
              <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>
            </svg>
          </div>
          <h2 className="text-xl font-bold text-white">Welcome to MedNexus!</h2>
          <p className="mt-1.5 text-sm text-white/80">Hi {name.split(" ")[0]} — you&apos;re all set.</p>
        </div>
        <div className="px-6 py-5 flex flex-col gap-4">
          <div className="flex flex-col gap-2.5">
            {[
              { icon: "📚", text: "Practice questions across all your modules" },
              { icon: "📊", text: "Track your progress and identify weak areas" },
              { icon: "🎯", text: "Take timed exams to sharpen your skills" },
            ].map(({ icon, text }) => (
              <div key={text} className="flex items-center gap-3">
                <span className="text-lg">{icon}</span>
                <span className="text-sm text-muted-foreground">{text}</span>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-xl bg-primary py-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            Start Learning
          </button>
        </div>
      </div>
    </div>
  )
}

function QuizSessionChoice({ title, description, primaryLabel, secondaryLabel, onPrimary, onSecondary, tertiaryLabel, onTertiary }: {
  title: string
  description: string
  primaryLabel: string
  secondaryLabel: string
  onPrimary: () => void
  onSecondary: () => void
  tertiaryLabel?: string
  onTertiary?: () => void
}) {
  return <div className="fixed inset-0 z-[200] flex items-center justify-center bg-foreground/45 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="quiz-session-title">
    <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl">
      <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary"><TimerIcon size={24} /></div>
      <h2 id="quiz-session-title" className="text-xl font-bold tracking-tight">{title}</h2>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>
      <div className="mt-6 flex flex-col gap-2">
        {tertiaryLabel && onTertiary && <button type="button" onClick={onTertiary} className="min-h-11 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground">{tertiaryLabel}</button>}
        <button type="button" autoFocus onClick={onPrimary} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90">{primaryLabel}</button>
        <button type="button" onClick={onSecondary} className="min-h-11 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700">{secondaryLabel}</button>
      </div>
    </div>
  </div>
}

// ── Main App ──────────────────────────────────────────────────────────────────
export function MedNexusApp() {
  const { user, authReady, progress, saveExamScore, requiresPasswordUpdate, saveActiveQuizSession, flushProgress, cloudEnabled, recordHistory, saveReviewSession } = useApp()
  const { loadQuestionSet, loadQuestionsByIds } = useQuestions()
  const { globalMode, setGlobalMode } = useStudyMode()

  const [screen, setScreen] = useState<Screen>("dashboard")
  const [navigationReady, setNavigationReady] = useState(false)
  const [quizRestoreError, setQuizRestoreError] = useState("")
  const [featuredGameMode, setFeaturedGameMode] = useState<FeaturedGameId | null>(null)
  const [platformConfig, setPlatformConfig] = useState<{
    registrationEnabled: boolean
    guestAccessEnabled: boolean
    maintenanceEnabled: boolean
    maintenanceMessage: string
  } | null>(null)



  const { activeStudyHub, setActiveStudyHub, appearanceOpen: themeOpen, setAppearanceOpen: setThemeOpen } = useApplicationShell()
  const activeStudyHubRef = useRef(activeStudyHub)
  activeStudyHubRef.current = activeStudyHub
  const [isExamActive, setIsExamActive] = useState(false)
  const [theorySearchQuery, setTheorySearchQuery] = useState("")
  const [theoryQuestionOpen, setTheoryQuestionOpen] = useState(false)
  const [theoryStudyMode, setTheoryStudyMode] = useState<TheoryStudyMode>("review")
  const [theoryNavigationKey, setTheoryNavigationKey] = useState(0)
  const [importerOpen, setImporterOpen] = useState(false)
  const [pendingEditorImport, setPendingEditorImport] = useState<import("@/lib/types").Question[] | null>(null)
  const [creditsOpen, setCreditsOpen] = useState(false)
  const [showWelcome, setShowWelcome] = useState(false)
  const [preparingQuiz, setPreparingQuiz] = useState(false)
  const preparingQuizRef = useRef(false)
  const [quizSetupError, setQuizSetupError] = useState("")
  const [pendingQuiz, setPendingQuiz] = useState<PendingQuiz | null>(null)
  const [resumeReviewOnOpen, setResumeReviewOnOpen] = useState(false)
  const [selectedStudyMode, setSelectedStudyMode] = useState<QuizMode | "review" | null>(null)
  const [initialReview, setInitialReview] = useState<{ session: ReviewSession; questions: Question[] } | null>(null)
  const [activeQuiz, setActiveQuiz] = useState<ActiveQuiz | null>(null)
  const activeQuizRef = useRef<ActiveQuiz | null>(null)
  activeQuizRef.current = activeQuiz
  const [resumeCandidate, setResumeCandidate] = useState<(Omit<ActiveQuiz, "questions"> & { questions?: Question[]; cachedClassLevel?: string }) | null>(null)
  const [resumePromptOpen, setResumePromptOpen] = useState(false)
  const [savingQuiz, setSavingQuiz] = useState(false)
  const [discardQuizOpen, setDiscardQuizOpen] = useState(false)
  const [offlineBlocked, setOfflineBlocked] = useState(false)
  const [quizRestoreRetry, setQuizRestoreRetry] = useState(0)
  const [modulesInitialModule, setModulesInitialModule] = useState<string | null>(null)
  const [lastResult, setLastResult] = useState<{
    result: BlockResult
    moduleName: string
    discipline: string | null
    lastSetup: { module: string; discipline: string | null } | null
    mode: QuizMode
    questions: Question[]
    answers: Record<string, string | string[] | null>
    earnedNP?: number
    earnedXP?: number
    payoutError?: string
    rewardAttemptId?: string
    gamificationEnabled?: boolean
    lockAnswers?: boolean
  } | null>(null)

  // Keep completed results in this tab so a refresh can render the same page.
  useEffect(() => {
    if (!user || screen !== "results" || lastResult) return
    try {
      const raw = sessionStorage.getItem(`mednexus:last-result:${user.uid}`)
      if (!raw) return
      const cached = JSON.parse(raw)
      if (cached && cached.result && Array.isArray(cached.questions) && cached.answers && typeof cached.moduleName === "string") setLastResult(cached)
    } catch { /* Storage may be unavailable; keep the results destination visible. */ }
  }, [user?.uid, screen, lastResult])

  useEffect(() => {
    fetch("/api/platform/config")
      .then((response) => response.json())
      .then((body) => setPlatformConfig(body.config ?? body ?? null))
      .catch(() => setPlatformConfig({
        registrationEnabled: true,
        guestAccessEnabled: true,
        maintenanceEnabled: false,
        maintenanceMessage: "",
      }))
  }, [])

  useEffect(() => {
    if (!authReady || !user || requiresPasswordUpdate || activeQuiz) return
    if (user.role === "user" && user.status !== "approved") return
    const stored = progress.savedQuizSession !== undefined ? progress.savedQuizSession : loadQuizSession(user.uid)
    if (!stored || stored.userId !== user.uid) {
      setResumeCandidate(null)
      if (screen === "quiz") setQuizRestoreError("No saved attempt is available on this account.")
      return
    }
    setResumeCandidate(current => current?.session === stored || (
      current?.session.userId === stored.userId &&
      current.session.startedAt === stored.startedAt &&
      current.session.updatedAt === stored.updatedAt
    ) ? current : {
      moduleName: stored.moduleName,
      discipline: stored.discipline,
      mode: stored.mode,
      startedAt: stored.startedAt,
      setupModule: stored.setupModule,
      gamificationEnabled: stored.gamificationEnabled,
      lockAnswers: stored.lockAnswers,
      session: stored,
    })
  }, [authReady, requiresPasswordUpdate, user, activeQuiz, progress.savedQuizSession, screen])

  useEffect(() => {
    if (screen !== "quiz" || activeQuiz || !resumeCandidate || resumeCandidate.session.userId !== user?.uid) return
    const { session: stored, questions: cachedQuestions } = resumeCandidate
    const controller = new AbortController()
    setQuizRestoreError("")
    const restore = async () => {
      try {
        const offlineOwner = academicOfflineOwner(stored.userId, user?.classLevel)
        const localSnapshot = stored.mode === "trial" ? await loadTrialQuestionSnapshot(offlineOwner, stored.startedAt).catch(() => null) : null
        controller.signal.throwIfAborted()
        const loaded = (resumeCandidate.cachedClassLevel === user?.classLevel ? cachedQuestions : undefined)
          ?? localSnapshot ?? await loadQuestionsByIds(stored.questionIds, false, stored.setupModule, controller.signal)
        if (controller.signal.aborted) return
        const restored = restoreQuizSession(stored, loaded)
        if (!restored) throw new Error("Saved questions unavailable")
        saveQuizSession(stored)
        if (stored.mode === "trial" && !localSnapshot) {
          void saveTrialQuestionSnapshot(offlineOwner, stored.startedAt, restored.questions).catch(() => {})
        }
        setActiveQuiz({ ...resumeCandidate, questions: restored.questions })
        setResumeCandidate(null)
      } catch {
        if (!controller.signal.aborted) setQuizRestoreError("Could not load the saved questions. Your attempt is still saved.")
      }
    }
    void restore()
    return () => controller.abort()
  }, [screen, activeQuiz, resumeCandidate, user?.uid, user?.classLevel, loadQuestionsByIds, quizRestoreRetry])

  useEffect(() => {
    if (screen !== "quiz" || activeQuiz || !quizRestoreError || !resumeCandidate) return
    const retry = () => setQuizRestoreRetry(value => value + 1)
    window.addEventListener("online", retry)
    return () => window.removeEventListener("online", retry)
  }, [screen, activeQuiz, quizRestoreError, resumeCandidate])

  useEffect(() => {
    const restoreFromLocation = () => {
      const hub = studyHubFromUrl()
      setActiveStudyHub(hub)
      const restoredScreen = learnerScreenFromUrl()
      setScreen(restoredScreen)
      setResumeReviewOnOpen(restoredScreen === "review")
      setNavigationReady(true)
    }
    restoreFromLocation()
    window.addEventListener("popstate", restoreFromLocation)
    return () => window.removeEventListener("popstate", restoreFromLocation)
  }, [setActiveStudyHub])

  const handleScreenNavigation = useCallback((nextScreen: Screen) => {
    if (nextScreen !== "review") { setInitialReview(null); setResumeReviewOnOpen(false) }
    if (typeof navigator !== "undefined" && !navigator.onLine && ONLINE_ONLY_SCREENS.has(nextScreen)) {
      setOfflineBlocked(true)
      return
    }
    if (activeStudyHub === "theory-vault") {
      clearPersistedTheoryQuestion()
      setTheoryQuestionOpen(false)
      setTheoryNavigationKey(current => current + 1)
    }
    window.history.pushState({}, "", learnerScreenUrl(nextScreen, activeStudyHub))
    if (nextScreen !== "game") setFeaturedGameMode(null)
    setScreen(nextScreen)
  }, [activeStudyHub])

  const handleStudyHubNavigation = useCallback((hub: StudyHubId) => {
    setInitialReview(null)
    const homeScreen = learnerHomeScreen(hub)
    setActiveStudyHub(hub)
    setScreen(homeScreen)
    window.history.replaceState(window.history.state, "", learnerScreenUrl(homeScreen, hub))
  }, [setActiveStudyHub])

  const handleQuizSessionChange = useCallback((session: QuizSession) => {
    const current = activeQuizRef.current
    if (!current || current.session.startedAt !== session.startedAt || current.session.userId !== session.userId) return
    const { session: updated, history } = checkpointQuizSession(
      { ...session, recordedQuestionIds: current.session.recordedQuestionIds ?? session.recordedQuestionIds },
      current.questions,
    )
    activeQuizRef.current = { ...current, session: updated }
    saveQuizSession(updated)
    if (history.length) recordHistory(history, updated)
    else saveActiveQuizSession(updated)
    setActiveQuiz(current => current ? { ...current, session: updated } : current)
  }, [recordHistory, saveActiveQuizSession])

  useEffect(() => {
    if (user?.role === "user" && user.status === "approved" && !requiresPasswordUpdate) {
      const key = `mednexus-welcome-seen-${user.uid}`
      if (!localStorage.getItem(key)) {
        setShowWelcome(true)
        localStorage.setItem(key, "1")
      }
    }
  }, [user?.uid, user?.role, user?.status, requiresPasswordUpdate])

  useEffect(() => {
    if (!authReady || user?.role !== "user" || user.status !== "approved" || requiresPasswordUpdate) return
    if (activeStudyHubRef.current === "mcq-qbank") void preloadTheoryDashboard().catch(() => undefined)
    return abortTheoryDashboardPreload
  }, [authReady, requiresPasswordUpdate, user?.role, user?.status, user?.uid])

  const safeScreen = screen
  const savedDashboardReview = user ? parseReviewSession(JSON.stringify(progress.savedReviewSession ?? null), user.uid) : null

  const handleReadyForQuiz = useCallback(async (config: { module: string; discipline: string | null; quick?: boolean }) => {
    if (preparingQuizRef.current) return
    if (config.quick && resumeCandidate) { setResumePromptOpen(true); return }
    preparingQuizRef.current = true
    setPreparingQuiz(true); setQuizSetupError("")
    try {
    let questions: Question[]
    let displayName: string

    const TRIAL_PREFIX = "__weak_trial__|"
    const EXAM_PREFIX  = "__weak_exam__|"
    const srsData = progress.srsData ?? {}

    if (config.module === "__weak__") {
      questions = sortByUrgency(getWeakAreaQuestions(progress.history), srsData)
      displayName = "Weak Areas"
    } else if (config.module.startsWith(TRIAL_PREFIX)) {
      const modName = config.module.slice(TRIAL_PREFIX.length)
      const weakTrialQs = getWeakAreaQuestions(progress.history.filter((e) => e.mode === "trial"))
      questions = weakTrialQs.filter((q) => (q.module?.trim() || q.subject) === modName)
      if (config.discipline) questions = questions.filter((q) => q.subject === config.discipline)
      questions = sortByUrgency(questions, srsData)
      displayName = config.discipline ?? modName
    } else if (config.module.startsWith(EXAM_PREFIX)) {
      const modName = config.module.slice(EXAM_PREFIX.length)
      const weakExamQs = getWeakAreaQuestions(progress.history.filter((e) => e.mode === "exam"))
      questions = weakExamQs.filter((q) => (q.module?.trim() || q.subject) === modName)
      if (config.discipline) questions = questions.filter((q) => q.subject === config.discipline)
      questions = sortByUrgency(questions, srsData)
      displayName = config.discipline ?? modName
    } else {
      questions = await loadQuestionSet({ module: config.module, discipline: config.discipline })
      displayName = config.module
    }

    if (config.quick && questions.length < 5) throw new Error("Quick Practice needs at least five available questions.")
    setSelectedStudyMode(config.quick ? "trial" : null)
    setPendingQuiz({ questions, moduleName: displayName, discipline: config.discipline, setupModule: config.module, quick: config.quick })
    } catch (error) { setQuizSetupError(error instanceof Error ? error.message : "Unable to load questions. Please try again.") }
    finally { preparingQuizRef.current = false; setPreparingQuiz(false) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadQuestionSet, progress.history, resumeCandidate])

  if (!authReady || !navigationReady) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <div className="flex h-12 w-12 animate-pulse items-center justify-center rounded-2xl bg-primary text-primary-foreground">
            <StethoscopeIcon size={26} />
          </div>
          <p className="text-sm">Loading MedNexus…</p>
        </div>
      </div>
    )
  }

  // Admins bypass the user login flow entirely
  if (!user) {
    return (
      <AuthScreen
        registrationEnabled={platformConfig?.registrationEnabled ?? false}
        guestAccessEnabled={platformConfig?.guestAccessEnabled ?? false}
      />
    )
  }

  // These checks only apply to regular users
  if (user) {
    if (requiresPasswordUpdate) return <ForcePasswordUpdate />
    if (user.role === "user" && user.status === "pending") return <PendingApprovalScreen />
    if (user.role === "user" && user.status === "rejected") return <RejectedScreen />
  }

  if (platformConfig?.maintenanceEnabled && !user.canAccessAdmin) {
    return <div className="flex min-h-screen items-center justify-center bg-background px-5 py-12 text-foreground">
      <div className="w-full max-w-md rounded-3xl border border-amber-400/40 bg-card p-7 text-center shadow-xl">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 text-2xl" aria-hidden>🛠️</div>
        <h1 className="mt-5 text-2xl font-bold">Study workspaces are under maintenance</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">{platformConfig.maintenanceMessage}</p>
        <p className="mt-4 text-xs text-muted-foreground">Your account and saved progress remain available. Please return shortly.</p>
      </div>
    </div>
  }

  function handleStartQuiz(selectedQuestions: Question[], gamificationEnabled: boolean, lockAnswers: boolean) {
    if (!pendingQuiz || !user || !selectedStudyMode || !selectedQuestions.length) return
    if (selectedStudyMode === "review") {
      const session: ReviewSession = { version: 1, userId: user.uid, module: pendingQuiz.moduleName,
        discipline: pendingQuiz.discipline, questionIds: selectedQuestions.map(q => q.id), currentIndex: 0,
        viewedIds: [selectedQuestions[0].id], gamificationEnabled: false, updatedAt: Date.now(), rewardId: crypto.randomUUID() }
      saveReviewSession(session)
      setInitialReview({ session, questions: selectedQuestions })
      setPendingQuiz(null)
      handleScreenNavigation("review")
      return
    }
    startScoredQuiz(pendingQuiz, selectedStudyMode, selectedQuestions, gamificationEnabled, lockAnswers)
  }

  function startScoredQuiz(setup: PendingQuiz, mode: QuizMode, selectedQuestions: Question[], gamificationEnabled: boolean, lockAnswers: boolean) {
    if (!user) return
    const startedAt = Date.now()
    const session = createQuizSession({
      userId: user.uid,
      questions: selectedQuestions,
      moduleName: setup.moduleName,
      discipline: setup.discipline,
      setupModule: setup.setupModule,
      mode,
      gamificationEnabled,
      lockAnswers,
      startedAt,
    })
    saveQuizSession(session)
    if (session.mode === "trial") {
      void saveTrialQuestionSnapshot(academicOfflineOwner(user.uid, user.classLevel), startedAt, selectedQuestions).catch(() => {})
    }
    saveActiveQuizSession(session)
    setResumeCandidate(null)
    setActiveQuiz({
      questions: selectedQuestions,
      moduleName: setup.moduleName,
      discipline: setup.discipline,
      mode,
      startedAt,
      setupModule: setup.setupModule,
      gamificationEnabled,
      lockAnswers,
      session,
    })
    setPendingQuiz(null)
    window.history.pushState({}, "", learnerScreenUrl("quiz", "mcq-qbank"))
    setScreen("quiz")
  }

  async function shuffleNewQuestions() {
    if (!lastResult?.lastSetup || lastResult.mode !== "trial" || preparingQuizRef.current) return
    preparingQuizRef.current = true
    setPreparingQuiz(true)
    try {
      const { module, discipline } = lastResult.lastSetup
      const pool = module.startsWith("__weak") ? getWeakAreaQuestions(
        progress.history.filter(entry => module.startsWith("__weak_trial__|") ? entry.mode === "trial" : module.startsWith("__weak_exam__|") ? entry.mode === "exam" : true)
      ).filter(question => (!discipline || question.subject === discipline) &&
        (!module.includes("|") || (question.module?.trim() || question.subject) === module.split("|")[1]))
        : await loadQuestionSet({ module, discipline })
      const seen = new Set(lastResult.questions.map(question => question.id))
      const fresh = [...new Map(pool.filter(question => !seen.has(question.id)).map(question => [question.id, question])).values()]
      const count = lastResult.questions.length
      if (fresh.length < count) {
        setQuizSetupError(`Only ${fresh.length} different questions are available for this ${count}-question block.`)
        return
      }
      startScoredQuiz({ questions: fresh, moduleName: lastResult.moduleName, discipline, setupModule: module }, "trial",
        buildCocktail(fresh, count), lastResult.gamificationEnabled ?? false, lastResult.lockAnswers ?? false)
    } catch (error) {
      setQuizSetupError(error instanceof Error ? error.message : "Could not load a new block.")
    } finally {
      preparingQuizRef.current = false
      setPreparingQuiz(false)
    }
  }

  function handleQuizComplete(result: BlockResult, history: HistoryEntry[], earnedNP?: number, earnedXP?: number, payoutError?: string, rewardAttemptId?: string) {
    if (!activeQuiz) return
    if (activeQuiz.mode === "exam" && result.timeTakenMs !== undefined) {
      const score: ExamScore = {
        id: `score-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        moduleName: activeQuiz.moduleName,
        discipline: activeQuiz.discipline,
        score: result.percentage,
        total: result.total,
        correct: result.correct,
        timeTakenMs: result.timeTakenMs,
        date: new Date().toISOString(),
      }
      saveExamScore(score)
    }
    // Reconstruct the answer map from history so ResultsScreen can open the review panel
    const answers: Record<string, string | string[] | null> = {}
    for (const entry of history) {
      answers[entry.questionId] = entry.selectedOption
    }
    const completedResult = {
      result,
      moduleName: activeQuiz.moduleName,
      discipline: activeQuiz.discipline,
      lastSetup: { module: activeQuiz.setupModule, discipline: activeQuiz.discipline },
      mode: activeQuiz.mode,
      gamificationEnabled: activeQuiz.gamificationEnabled,
      lockAnswers: activeQuiz.lockAnswers,
      questions: activeQuiz.questions,
      answers,
      earnedNP,
      earnedXP,
      payoutError,
      rewardAttemptId,
    }
    setLastResult(completedResult)
    if (user) {
      try {
        sessionStorage.removeItem(`mednexus:last-result:${user.uid}`)
        sessionStorage.setItem(`mednexus:last-result:${user.uid}`, JSON.stringify(completedResult))
      } catch { /* The completed result remains available until this tab reloads. */ }
    }
    window.history.replaceState({}, "", learnerScreenUrl("results", "mcq-qbank"))
    if (user) clearQuizSession(user.uid)
    saveActiveQuizSession(null)
    setResumeCandidate(null)
    setActiveQuiz(null)
    setScreen("results")
  }

  async function pauseQuiz() {
    if (!activeQuiz || savingQuiz) return
    setSavingQuiz(true)
    try {
      const checkpoint = checkpointQuizSession(activeQuiz.session, activeQuiz.questions)
      recordHistory(checkpoint.history)
      const saved = checkpoint.session
      activeQuizRef.current = { ...activeQuiz, session: saved }
      setActiveQuiz(activeQuizRef.current)
      saveQuizSession(saved)
      saveActiveQuizSession(saved)
      await flushProgress()
      const latest = activeQuizRef.current ?? { ...activeQuiz, session: saved }
      setResumeCandidate({ ...latest, cachedClassLevel: user?.classLevel })
      activeQuizRef.current = null
      setResumePromptOpen(false)
      setDiscardQuizOpen(false)
      setActiveQuiz(null)
      handleScreenNavigation("dashboard")
    } finally { setSavingQuiz(false) }
  }

  function resumeSavedAttempt() {
    if (!resumeCandidate) return
    setActiveStudyHub("mcq-qbank")
    setQuizRestoreError("")
    setResumePromptOpen(false)
    setDiscardQuizOpen(false)
    window.history.pushState({}, "", learnerScreenUrl("quiz", "mcq-qbank"))
    setScreen("quiz")
  }

  function exitQuiz() {
    setDiscardQuizOpen(true)
  }

  if (safeScreen === "quiz" && !activeQuiz) {
    return <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6">
      <p role={quizRestoreError ? "alert" : "status"}>{quizRestoreError || "Restoring your attempt…"}</p>
      {quizRestoreError && resumeCandidate && <button type="button" onClick={() => setQuizRestoreRetry(value => value + 1)} className="rounded-xl bg-primary px-4 py-3 text-primary-foreground">Retry saved attempt</button>}
      {quizRestoreError && <button type="button" onClick={() => handleScreenNavigation("dashboard")} className="rounded-xl bg-primary px-4 py-3 text-primary-foreground">Back to dashboard</button>}
    </div>
  }

  if (safeScreen === "quiz" && activeQuiz) {
    return (
      <div className="h-screen">
        <QuizSimulator questions={activeQuiz.questions} moduleName={activeQuiz.moduleName} mode={activeQuiz.mode} gamificationEnabled={activeQuiz.gamificationEnabled} session={activeQuiz.session} onSessionChange={handleQuizSessionChange} onExit={exitQuiz} onComplete={handleQuizComplete} />
        {discardQuizOpen && <QuizSessionChoice title="Pause or discard this attempt?" description={`${Object.values(activeQuiz.session.answers).filter(answer => answer !== null).length} of ${activeQuiz.questions.length} questions answered. ${activeQuiz.mode === "exam" ? "The exam timer keeps running while you are away." : "Save your place and continue whenever you are ready."}`} tertiaryLabel={activeQuiz.mode === "trial" ? (savingQuiz ? "Saving progress…" : "Save progress & return to dashboard") : undefined} onTertiary={activeQuiz.mode === "trial" ? () => void pauseQuiz() : undefined} primaryLabel="Keep studying" secondaryLabel="Discard attempt" onPrimary={() => setDiscardQuizOpen(false)} onSecondary={() => { clearQuizSession(user.uid); saveActiveQuizSession(null); setResumeCandidate(null); setDiscardQuizOpen(false); setActiveQuiz(null); handleScreenNavigation("dashboard") }} />}
      </div>
    )
  }

  return (
    <>
    {offlineBlocked && <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/55 p-4"><div role="dialog" aria-modal="true" aria-labelledby="online-required-title" className="w-full max-w-sm rounded-3xl border border-border bg-card p-6 text-center shadow-2xl"><ZapIcon size={28} className="mx-auto text-amber-500"/><h2 id="online-required-title" className="mt-3 text-lg font-bold">Internet connection required</h2><p className="mt-2 text-sm text-muted-foreground">Live assessments, multiplayer, rankings, and the Nexus Store are available when you are online. Your downloaded MCQs and Theory sets still work offline.</p><button type="button" onClick={() => setOfflineBlocked(false)} className="mt-5 min-h-11 w-full rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground">Continue offline</button></div></div>}
    {resumeCandidate && resumePromptOpen && <QuizSessionChoice title={resumeCandidate.mode === "exam" && Date.now() >= resumeCandidate.session.startedAt + resumeCandidate.session.durationSeconds * 1000 ? "Exam time has expired" : "Continue your saved attempt?"} description={resumeCandidate.mode === "exam" ? "Exam time kept running while you were away. Resume to submit the remaining answers, or discard this attempt." : "Trial Mode is untimed. Your question order, answers, and review state are ready."} primaryLabel="Resume" secondaryLabel="Discard" onPrimary={resumeSavedAttempt} onSecondary={() => { clearQuizSession(user.uid); saveActiveQuizSession(null); setResumeCandidate(null); setResumePromptOpen(false) }} tertiaryLabel="Back to dashboard" onTertiary={() => setResumePromptOpen(false)} />}
    <TutorialProvider activeHub={activeStudyHub} currentScreen={safeScreen} welcomeOpen={showWelcome} onNavigate={handleScreenNavigation} blocked={Boolean(pendingQuiz || activeQuiz || isExamActive || theoryQuestionOpen || themeOpen || importerOpen || creditsOpen || loadActiveRoomSession(user.uid) || loadSoloGameSession(user.uid))}>
    <LearnerWorkspaceShell
      screen={safeScreen}
      onNavigate={handleScreenNavigation}
      onSelectStudyHub={handleStudyHubNavigation}
      onOpenAppearance={() => setThemeOpen(true)}
      modeControl={activeStudyHub === "theory-vault" && theoryQuestionOpen
          ? <TheoryStudyModeToggle mode={theoryStudyMode} onChange={setTheoryStudyMode} />
          : undefined}
      headerSlot={activeStudyHub === "theory-vault" && !theoryQuestionOpen ? (
        <label className="mr-1 flex h-8 min-w-0 w-full max-w-[10.5rem] items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2.5 text-sm transition-all focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/25 sm:mr-2 sm:h-9 sm:max-w-xl sm:gap-2 sm:rounded-xl sm:px-3 lg:max-w-2xl">
          <SearchIcon size={15} className="shrink-0 text-muted-foreground" />
          <input
            value={theorySearchQuery}
            onChange={e => setTheorySearchQuery(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && theorySearchQuery.trim()) handleScreenNavigation("theory-search") }}
            placeholder="Search Theory Vault…"
            className="min-w-0 w-full bg-transparent outline-none text-foreground placeholder:text-muted-foreground"
          />
          {theorySearchQuery && (
            <button type="button" onClick={() => setTheorySearchQuery("")} aria-label="Clear search" className="shrink-0 text-muted-foreground hover:text-foreground">
              <XIcon size={14} />
            </button>
          )}
        </label>
      ) : activeStudyHub === "mcq-qbank" && MCQ_HEADER_TITLES[safeScreen] ? <WorkspaceHeaderTitle title={MCQ_HEADER_TITLES[safeScreen]} screen={safeScreen} /> : undefined}
      hideBottomNavigation={isExamActive || (activeStudyHub === "theory-vault" && theoryQuestionOpen)}
    >
          {(safeScreen === "dashboard" || safeScreen === "theory-dashboard") && <DashboardNotification />}
          {(safeScreen === "dashboard" || safeScreen === "theory-dashboard") && resumeCandidate?.mode === "trial" && (
            <section className="relative mb-4 overflow-hidden rounded-2xl border border-primary/30 bg-primary/10 px-4 py-3 text-foreground shadow-sm sm:px-5" aria-label="Saved MCQ attempt">
              <div className="relative flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/15" aria-hidden="true">
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-75 motion-reduce:animate-none" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-primary" />
                    </span>
                  </div>
                  <div className="min-w-0">
                    <h2 className="break-words text-sm font-bold leading-snug sm:text-base">Continue Trial</h2>
                    <p className="mt-0.5 break-words text-sm font-semibold">{resumeCandidate.moduleName}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{Object.values(resumeCandidate.session.answers).filter(answer => answer !== null).length} of {resumeCandidate.session.questionIds.length} questions answered</p>
                  </div>
                </div>
                <button type="button" onClick={resumeSavedAttempt} className="flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-3 py-2 text-sm font-bold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90">Continue <span aria-hidden="true">→</span></button>
              </div>
              <div className="relative mt-2 h-1 overflow-hidden rounded-full bg-primary/15" role="progressbar" aria-label="Saved attempt progress" aria-valuemin={0} aria-valuemax={resumeCandidate.session.questionIds.length} aria-valuenow={Object.values(resumeCandidate.session.answers).filter(answer => answer !== null).length}><div className="h-full rounded-full bg-primary" style={{ width: `${Object.values(resumeCandidate.session.answers).filter(answer => answer !== null).length / resumeCandidate.session.questionIds.length * 100}%` }} /></div>
            </section>
          )}
          {(safeScreen === "dashboard" || safeScreen === "theory-dashboard") && savedDashboardReview && (
            <section className="relative mb-4 overflow-hidden rounded-2xl border border-primary/30 bg-primary/10 px-4 py-3 text-foreground shadow-sm sm:px-5" aria-label="Saved review">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/15">📖</span>
                  <div className="min-w-0"><h2 className="break-words text-sm font-bold leading-snug sm:text-base">Continue Review</h2>
                    <p className="mt-0.5 break-words text-sm font-semibold">{savedDashboardReview.module}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{savedDashboardReview.viewedIds.length} of {savedDashboardReview.questionIds.length} questions reviewed</p></div>
                </div>
                <button type="button" onClick={() => { setInitialReview(null); setResumeReviewOnOpen(true); handleScreenNavigation("review") }} className="flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-foreground px-3 py-2 text-sm font-bold text-background shadow-sm hover:bg-foreground/85">Continue <span aria-hidden="true">→</span></button>
              </div>
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-primary/15" role="progressbar" aria-label="Saved review progress" aria-valuemin={0} aria-valuemax={savedDashboardReview.questionIds.length} aria-valuenow={savedDashboardReview.viewedIds.length}><div className="h-full rounded-full bg-primary" style={{ width: `${savedDashboardReview.viewedIds.length / savedDashboardReview.questionIds.length * 100}%` }} /></div>
            </section>
          )}
          {safeScreen === "dashboard" && (
            <Dashboard onReadyForQuiz={handleReadyForQuiz} onQuickPractice={module => void handleReadyForQuiz({ module, discipline: null, quick: true })} onOpenModules={(mod) => { setModulesInitialModule(mod ?? null); handleScreenNavigation("modules") }} onOpenWeakAreas={() => handleScreenNavigation("weak-areas")} onOpenLiveAssessments={() => handleScreenNavigation("live-assessments")} />
          )}
          {safeScreen === "theory-dashboard" && <TheoryVault key={`theory-dashboard-${theoryNavigationKey}`} initialView="Dashboard" initialDashboard={getRecentTheoryDashboard()} externalQuery={theorySearchQuery} onExternalQueryChange={setTheorySearchQuery} onQuestionViewChange={setTheoryQuestionOpen} studyMode={theoryStudyMode} onStudyModeChange={setTheoryStudyMode} />}
          {safeScreen === "theory-browse" && <TheoryVault key={`theory-browse-${theoryNavigationKey}`} initialView="Browse Questions" externalQuery={theorySearchQuery} onExternalQueryChange={setTheorySearchQuery} onQuestionViewChange={setTheoryQuestionOpen} studyMode={theoryStudyMode} onStudyModeChange={setTheoryStudyMode} />}
          {safeScreen === "theory-bookmarks" && <TheoryVault key={`theory-bookmarks-${theoryNavigationKey}`} initialView="Bookmarks" externalQuery={theorySearchQuery} onExternalQueryChange={setTheorySearchQuery} onQuestionViewChange={setTheoryQuestionOpen} studyMode={theoryStudyMode} onStudyModeChange={setTheoryStudyMode} />}
          {safeScreen === "theory-notes" && <TheoryVault key={`theory-notes-${theoryNavigationKey}`} initialView="My Notes" externalQuery={theorySearchQuery} onExternalQueryChange={setTheorySearchQuery} onQuestionViewChange={setTheoryQuestionOpen} studyMode={theoryStudyMode} onStudyModeChange={setTheoryStudyMode} />}
          {safeScreen === "theory-revision" && <TheoryVault key={`theory-revision-${theoryNavigationKey}`} initialView="Revision Queue" externalQuery={theorySearchQuery} onExternalQueryChange={setTheorySearchQuery} onQuestionViewChange={setTheoryQuestionOpen} studyMode={theoryStudyMode} onStudyModeChange={setTheoryStudyMode} />}
          {safeScreen === "theory-progress" && <TheoryVault key={`theory-progress-${theoryNavigationKey}`} initialView="Progress" externalQuery={theorySearchQuery} onExternalQueryChange={setTheorySearchQuery} onQuestionViewChange={setTheoryQuestionOpen} studyMode={theoryStudyMode} onStudyModeChange={setTheoryStudyMode} />}
          {safeScreen === "theory-search" && <TheoryVault key={`theory-search-${theoryNavigationKey}`} initialView="Search" externalQuery={theorySearchQuery} onExternalQueryChange={setTheorySearchQuery} onQuestionViewChange={setTheoryQuestionOpen} studyMode={theoryStudyMode} onStudyModeChange={setTheoryStudyMode} />}
          {safeScreen === "dashboard" && <DashboardGames onSelect={mode => { setFeaturedGameMode(mode); handleScreenNavigation("game") }} onOpenGames={() => { setFeaturedGameMode(null); handleScreenNavigation("game") }} />}
          {(safeScreen === "dashboard" || safeScreen === "theory-dashboard") && <DashboardCosmetics onOpenStore={() => handleScreenNavigation("store-cosmetics")} />}
          {safeScreen === "review" && <ReviewWorkspace resumeOnOpen={resumeReviewOnOpen} onResumeRequested={() => setResumeReviewOnOpen(false)} initialReview={initialReview} onInitialReviewLoaded={() => setInitialReview(null)} onExit={() => handleScreenNavigation("dashboard")} />}
      {safeScreen === "modules" && <ModuleLibrary onReadyForQuiz={handleReadyForQuiz} initialModule={modulesInitialModule} />}
          {safeScreen === "weak-areas" && <WeakAreasScreen onReadyForQuiz={handleReadyForQuiz} mode={globalMode} />}
          {safeScreen === "profile" && <ProfileHistory activeHub={activeStudyHub} onNavigate={handleScreenNavigation} />}
          {safeScreen === "leaderboard" && <LeaderboardScreen onNavigate={handleScreenNavigation} />}
          {safeScreen === "live-assessments" && <LiveAssessmentsScreen onExamActiveChange={setIsExamActive} />}
          {safeScreen === "game" && <GameMode initialMode={featuredGameMode} onExit={() => handleScreenNavigation("dashboard")} onOpenStore={() => handleScreenNavigation("store")} />}
          {safeScreen === "store" && <NexusStoreHub onNavigate={handleScreenNavigation} />}
          {safeScreen === "store-supply" && <NexusStoreSupplyPage onBack={() => handleScreenNavigation("store")} />}
          {safeScreen === "store-cosmetics" && <NexusStoreCosmeticsPage onBack={() => handleScreenNavigation("store")} />}
          {safeScreen === "store-vault" && <NexusStoreVaultPage onBack={() => handleScreenNavigation("store")} />}
          {safeScreen === "results" && !lastResult && <p role="status">The results for this attempt are unavailable on this device.</p>}
          {safeScreen === "results" && lastResult && <ResultsScreen result={lastResult.result} moduleName={lastResult.moduleName} mode={lastResult.mode} questions={lastResult.questions} answers={lastResult.answers} earnedNP={lastResult.earnedNP} earnedXP={lastResult.earnedXP} payoutError={lastResult.payoutError} rewardAttemptId={lastResult.rewardAttemptId} onShuffle={lastResult.lastSetup && lastResult.mode === "trial" ? shuffleNewQuestions : undefined} onReturn={() => handleScreenNavigation("dashboard")} onRetry={() => { if (lastResult.lastSetup) handleReadyForQuiz(lastResult.lastSetup) }} />}
    </LearnerWorkspaceShell>
      {preparingQuiz && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-background/70 backdrop-blur-sm"><p role="status" className="rounded-xl bg-card p-5 font-semibold shadow-lg">Loading questions…</p></div>}
      <Modal open={Boolean(quizSetupError)} onClose={() => setQuizSetupError("")} title="Unable to open questions"><p role="alert">{quizSetupError}</p></Modal>
      <Modal open={pendingQuiz !== null && selectedStudyMode === null} onClose={() => setPendingQuiz(null)} title="How would you like to study?" widthClass="max-w-sm" animated={false}>
        <p className="mb-4 text-sm text-muted-foreground">{pendingQuiz?.moduleName}{pendingQuiz?.discipline ? " · " + pendingQuiz.discipline : ""}</p>
        <div className="grid gap-3">
          {([{ mode: "trial", title: "Trial", description: "Untimed practice with answer feedback." },
            { mode: "exam", title: "Exam", description: "Timed practice with results at the end." },
            { mode: "review", title: "Review", description: "Read revealed answers and explanations." }] as const).map(option =>
            <button key={option.mode} type="button" onClick={() => { if (option.mode !== "review" && resumeCandidate) { setPendingQuiz(null); setResumePromptOpen(true); return }; setSelectedStudyMode(option.mode); if (option.mode !== "review") setGlobalMode(option.mode) }} className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-left transition-colors hover:bg-primary/10">
              <span className="block font-bold">{option.title}</span><span className="mt-1 block text-xs text-muted-foreground">{option.description}</span>
            </button>)}
        </div>
      </Modal>
      <QuantityModal
        key={pendingQuiz?.quick ? "quick-practice" : selectedStudyMode ?? "choose-mode"}
        quick={pendingQuiz?.quick}
        open={pendingQuiz !== null && selectedStudyMode !== null}
        label={pendingQuiz?.discipline ?? pendingQuiz?.moduleName ?? ""}
        sublabel={pendingQuiz?.discipline ? pendingQuiz.moduleName : undefined}
        questions={pendingQuiz?.questions ?? []}
        mode={selectedStudyMode === "review" ? undefined : selectedStudyMode ?? globalMode}
        review={selectedStudyMode === "review"}
        onClose={() => setPendingQuiz(null)}
        onStart={handleStartQuiz}
      />

      <AppearanceModal open={themeOpen} onClose={() => setThemeOpen(false)} />
      {importerOpen && (
        <UniversalImporter
          onImport={(qs) => {
            setPendingEditorImport(qs)
            setScreen("question-editor")
            setImporterOpen(false)
          }}
          onClose={() => setImporterOpen(false)}
        />
      )}
      <CreditsModal open={creditsOpen} onClose={() => setCreditsOpen(false)} />
      {showWelcome && user && <WelcomeModal name={user.name} onClose={() => setShowWelcome(false)} />}
    </TutorialProvider>
    </>
  )
}

