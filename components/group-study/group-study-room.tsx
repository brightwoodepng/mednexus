"use client"

import Link from "next/link"
import { TheoryGroupQuestion, TheoryGroupSummary, type TheoryRoomContent } from "@/components/group-study/theory-group-question"
import { useApplicationShell } from "@/components/authenticated-application-shell"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Check, ChevronDown, Clock3, Copy, Crown, Flag, LogOut, Play, ShieldCheck, SlidersHorizontal, Trophy, Users, X } from "lucide-react"
import { multiplayerApi, MultiplayerApiError } from "@/lib/multiplayer-api"
import { forgetGroupStudyPin, LAST_GROUP_STUDY_PIN_KEY, rememberGroupStudyPin } from "@/lib/group-study-client"
import type { QuestionExplanation, QuestionMedia, QuestionOption } from "@/lib/types"
import { useEconomy } from "@/contexts/economy-context"

type Member = { userId: string; name: string; avatar?: string | null; role: "host" | "member"; isGuest: boolean; rank: number; ready: boolean; hasSubmitted: boolean; firstEligibleQuestion: number | null; eligibleQuestions: number; questionsAttempted: number; correctAnswers: number; incorrectAnswers: number; eligibleUnanswered: number; accuracy: number; currentStreak: number; highestStreak: number; roomScore: number; sessionNpEarned: number; connectionStatus: "online" | "disconnected" | "left" }
type NavigationMode = "host_paced" | "browse_ahead" | "answer_ahead" | "anyone_advances"
export type RoomState = {
  personal?: { note: string; bookmark: boolean; revision: boolean } | null
  room: { studyType: "mcq" | "theory"; startedAt?: string | null; createdAt: string; completedAt?: string | null; id: string; pin: string; hostUserId: string; moduleId: string; discipline: string | null; difficulty: string; questionCount: number; timerSeconds: number | null; status: string; phase: string; currentQuestionIndex: number; viewedQuestionIndex: number; isLiveQuestion: boolean; navigationMode: NavigationMode; questionOpenedAt: string | null; answerClosesAt: string | null; answerClosedAt: string | null; expiresAt: string; version: number; capacity: number; memberCount: number }
  viewer: Member | null
  viewerFlags: number[]
  viewerAnsweredQuestions: number[]
  members: Member[]
  question: null | { theory?: TheoryRoomContent; roomQuestionId: string; position: number; id: string; subject: string; vignette: string; contextContent?: string | null; media?: QuestionMedia[]; mediaBase64?: string | null; multiple: boolean; options: QuestionOption[]; correctAnswer?: string | string[]; explanation?: QuestionExplanation | null }
  answerState: { submitted: boolean; selectedAnswer: string | string[] | null; isCorrect: boolean | null; npEarned: number; correctCount: number | null; incorrectCount: number | null; unansweredCount: number | null; optionCounts: Record<string, number> | null }
  finalReview: Array<{ opened?: boolean; revealed?: boolean; roomQuestionId: string; position: number; question: { theory?: TheoryRoomContent; id: string; vignette: string; options: QuestionOption[]; correctAnswer: string | string[]; explanation: QuestionExplanation | null }; selectedAnswer: unknown; isCorrect: boolean | null; correctCount: number; answerCount: number }>
}

export function GroupStudyRoom({ pin }: { pin: string }) {
  const { refresh: refreshEconomy } = useEconomy()
  const { setActiveStudyHub } = useApplicationShell()
  const actionInFlight = useRef(false)
  const [state, setState] = useState<RoomState | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<string | string[] | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const [viewedPosition, setViewedPosition] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now())
  const roomRequestRef = useRef(0)
  const currentState = useRef<RoomState | null>(null)
  const lastFullRefresh = useRef(0)
  const pollInFlight = useRef(false)
  const [unavailablePin, setUnavailablePin] = useState<string | null>(null)
  const applyRoomState = useCallback((next: RoomState) => {
    currentState.current = next
    lastFullRefresh.current = Date.now()
    setState(next)
  }, [])

  const act = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    if (actionInFlight.current) return
    actionInFlight.current = true
    roomRequestRef.current += 1
    setBusy(true); setError("")
    try {
      const next = await multiplayerApi<RoomState>(`/api/group-study/${pin}`, { method: "POST", body: JSON.stringify({ action, ...(viewedPosition === null ? {} : { questionPosition: viewedPosition }), ...extra }) })
      if (["next", "previous", "start"].includes(action)) setViewedPosition(null)
      applyRoomState(next)
      if (action === "submit" || (action === "next" && next.room.phase === "completed")) void refreshEconomy()
      return next
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to update the room"); throw error } finally { actionInFlight.current = false; setBusy(false) }
  }, [applyRoomState, pin, refreshEconomy, viewedPosition])
  const load = useCallback(async () => {
    if (actionInFlight.current || pollInFlight.current) return
    pollInFlight.current = true
    const requestId = ++roomRequestRef.current
    const params = new URLSearchParams()
    if (viewedPosition !== null) params.set("question", String(viewedPosition))
    const known = currentState.current?.room
    // Refresh profile names and avatars periodically since those can change
    // independently of the room version.
    if (known?.pin === pin && known.studyType === "mcq" && Date.now() - lastFullRefresh.current < 60_000) {
      params.set("knownVersion", String(known.version))
      params.set("knownPosition", String(known.viewedQuestionIndex))
    }
    try {
      const next = await multiplayerApi<RoomState | { unchanged: true }>(`/api/group-study/${pin}?${params}`)
      if (requestId !== roomRequestRef.current) return
      if (!("unchanged" in next)) applyRoomState(next)
      setError("")
    } catch (error) {
      if (requestId !== roomRequestRef.current) return
      if (error instanceof MultiplayerApiError && error.code === "NOT_A_MEMBER") await act("join").catch(() => undefined)
      else {
        if (error instanceof MultiplayerApiError && error.code === "ROOM_EXPIRED") setUnavailablePin(pin)
        setError(error instanceof Error ? error.message : "Unable to load the room")
      }
    } finally {
      pollInFlight.current = false
    }
  }, [act, applyRoomState, pin, viewedPosition])
  const navigateTo = useCallback(async (position: number | null) => {
    setViewedPosition(position)
    if (actionInFlight.current) return
    const requestId = ++roomRequestRef.current
    try {
      const next = await multiplayerApi<RoomState>(`/api/group-study/${pin}${position === null ? "" : `?question=${position}`}`)
      if (requestId !== roomRequestRef.current) return
      applyRoomState(next); setError("")
    } catch (error) {
      if (requestId === roomRequestRef.current) setError(error instanceof Error ? error.message : "Unable to load the question")
    }
  }, [applyRoomState, pin])
  useEffect(() => {
    rememberGroupStudyPin(pin)
  }, [pin])
  useEffect(() => {
    if (!state || !["completed", "ended", "expired"].includes(state.room.status)) return
    if (window.localStorage.getItem(LAST_GROUP_STUDY_PIN_KEY) === pin) forgetGroupStudyPin()
  }, [pin, state?.room.status])
  useEffect(() => {
    let cancelled = false
    const join = async () => {
      for (let attempt = 0; attempt < 3 && !cancelled; attempt++) {
        try {
          const next = await multiplayerApi<RoomState>(`/api/group-study/${pin}`, { method: "POST", body: JSON.stringify({ action: "join" }) })
          if (!cancelled) { applyRoomState(next); setError("") }
          return
        } catch (error) {
          if (!(error instanceof MultiplayerApiError) || error.code !== "ROOM_NOT_FOUND" || attempt === 2) {
            if (!cancelled) setError(error instanceof Error ? error.message : "Unable to join the room")
            return
          }
          await new Promise(resolve => window.setTimeout(resolve, 350 * (attempt + 1)))
        }
      }
    }
    void join()
    return () => { cancelled = true }
  }, [applyRoomState, pin])
  const roomStatus = state?.room.pin === pin ? state.room.status : undefined
  const roomUnavailable = unavailablePin === pin
  useEffect(() => {
    if (roomUnavailable || (roomStatus && ["completed", "ended", "expired"].includes(roomStatus))) return
    const poll = window.setInterval(() => void load(), 2500)
    return () => window.clearInterval(poll)
  }, [load, roomStatus, roomUnavailable])
  useEffect(() => { const tick = window.setInterval(() => setNow(Date.now()), 250); return () => window.clearInterval(tick) }, [])
  useEffect(() => { setSelected(state?.answerState.selectedAnswer ?? null) }, [state?.question?.roomQuestionId, state?.answerState.selectedAnswer])
  useEffect(() => { if (state?.room.phase === "reveal" || state?.room.phase === "completed") void refreshEconomy() }, [state?.room.phase, refreshEconomy])
  useEffect(() => {
    if (state?.viewer?.role !== "host" || state.room.phase !== "question_open" || !window.matchMedia("(max-width: 767px)").matches) return
    const frame = window.requestAnimationFrame(() => document.getElementById("group-study-question-card")?.scrollIntoView({ block: "start" }))
    return () => window.cancelAnimationFrame(frame)
  }, [state?.room.currentQuestionIndex, state?.room.phase, state?.viewer?.role])

  useEffect(() => {
    if (state?.room.studyType) setActiveStudyHub(state.room.studyType === "theory" ? "theory-vault" : "mcq-qbank")
  }, [state?.room.studyType, setActiveStudyHub])

  const secondsLeft = state?.room.answerClosesAt ? Math.max(0, Math.ceil((new Date(state.room.answerClosesAt).getTime() - now) / 1000)) : null
  const isHost = state?.viewer?.role === "host"
  const reveal = state ? Boolean(state.question?.correctAnswer) : false
  const eligible = state?.viewer?.firstEligibleQuestion !== null && Number(state?.viewer?.firstEligibleQuestion) <= Number(state?.room.viewedQuestionIndex)

  if (!state) return <main className="grid min-h-screen place-items-center bg-background p-6 text-foreground"><div className="w-full max-w-md rounded-3xl border bg-card p-7 text-center shadow-sm"><div className="mx-auto h-10 w-10 animate-pulse rounded-2xl bg-primary/20"/><h1 className="mt-4 text-lg font-bold">Joining Group Study {pin}</h1><p className="mt-2 text-sm text-muted-foreground">Restoring your membership and room progress…</p>{error && <p className="mt-4 rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}<Link href="/group-study" className="mt-5 inline-block text-sm font-semibold text-primary hover:underline">Back to Group Study</Link></div></main>

  async function start() { try { await act("start") } catch (error) { if (error instanceof MultiplayerApiError && error.code === "UNREADY_MEMBERS" && window.confirm(`${error.message}. Start anyway?`)) await act("start", { force: true }) } }
  async function close() { try { await act("close") } catch (error) { if (error instanceof MultiplayerApiError && error.code === "UNANSWERED_MEMBERS" && window.confirm(`${error.message}. Close answering anyway?`)) await act("close", { force: true }) } }
  async function leave() { await act("leave").catch(() => undefined); window.location.href = "/group-study" }
  const invite = typeof window === "undefined" ? `/group-study/${pin}` : `${window.location.origin}/group-study/${pin}`

  return <main className="min-h-screen bg-background text-foreground">
    <header className="sticky top-14 z-30 border-b bg-background/95 backdrop-blur"><div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6"><Link href="/group-study" className="hidden font-black tracking-tight md:block">MedNexus <span className="text-primary">Group Study</span></Link><span className="ml-auto rounded-lg bg-muted px-2.5 py-1 font-mono text-sm font-bold">PIN {pin}</span>{secondsLeft !== null && state.room.phase === "question_open" && <span className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-sm font-bold ${secondsLeft <= 10 ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary"}`}><Clock3 size={14}/>{secondsLeft}s</span>}<button onClick={() => setPanelOpen(value => !value)} className="flex h-9 w-9 items-center justify-center rounded-xl border text-primary lg:hidden" aria-label={state.room.studyType === "theory" ? "Open participants" : "Open leaderboard"}><Trophy size={18}/></button></div></header>
    {error && <div role="alert" className="mx-auto mt-4 max-w-7xl px-4 sm:px-6"><div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</div></div>}
    <div className="mx-auto grid max-w-7xl gap-5 px-4 py-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <section className="min-w-0">{state.room.studyType === "theory" && secondsLeft === 0 && <p role="status" className="mb-3 rounded-xl border p-3 text-sm">Discussion time is up. You can continue talking or move on when ready.</p>}{state.room.phase === "lobby" ? <Lobby state={state} invite={invite} busy={busy} isHost={Boolean(isHost)} onReady={ready => act("ready", { ready })} onStart={start} onLeave={leave} onMode={navigationMode => act("navigation-mode", { navigationMode })}/>
        : state.room.studyType === "theory" ? <>{state.room.phase === "completed" && viewedPosition === null ? <TheoryGroupSummary state={state} navigate={position => void navigateTo(position)}/> : <TheoryGroupQuestion key={`${state.viewer?.userId}:${state.question?.id}`} state={state} busy={busy} act={act} navigate={position => void navigateTo(position)}/>}</>
        : ["completed", "ended", "expired"].includes(state.room.phase) ? <GroupFinalResults state={state}/>
        : <Question state={state} reveal={reveal} eligible={Boolean(eligible)} selected={selected} busy={busy} onSelect={setSelected} onSubmit={() => act("submit", { answer: selected, questionPosition: state.room.viewedQuestionIndex })} isHost={Boolean(isHost)} onClose={close} onNext={() => { setViewedPosition(null); return act("next", { questionPosition: state.room.currentQuestionIndex }) }} onToggleFlag={() => act("flag", { questionPosition: state.room.viewedQuestionIndex })} onNavigate={position => void navigateTo(position === state.room.currentQuestionIndex ? null : position)} onMode={navigationMode => act("navigation-mode", { navigationMode })}/>}</section>
      <aside className={`${panelOpen ? "fixed inset-x-3 bottom-3 top-20 z-40 block overflow-auto rounded-3xl border bg-card p-4 shadow-2xl" : "hidden"} lg:sticky lg:top-20 lg:block lg:max-h-[calc(100vh-6rem)] lg:overflow-auto lg:rounded-3xl lg:border lg:bg-card lg:p-4 lg:shadow-sm`}><div className="mb-3 flex items-center justify-between"><div><h2 className="font-bold">{state.room.studyType === "theory" ? "Participants" : "Leaderboard"}</h2><p className="text-xs text-muted-foreground">{state.room.memberCount} of {state.room.capacity} members joined</p></div><button className="lg:hidden" onClick={() => setPanelOpen(false)}><X size={20}/></button></div><>{state.room.studyType === "theory" ? <div className="space-y-3">{state.members.map(member => <div key={member.userId} className="flex items-center gap-3 rounded-xl border p-3"><Avatar member={member}/><div><p className="text-sm font-semibold">{member.name}{member.role === "host" ? " · Host" : ""}</p><p className="text-sm text-muted-foreground">{member.connectionStatus}</p></div></div>)}</div> : <Leaderboard members={state.members}/>}</><button onClick={leave} className="mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-xl border text-sm font-semibold text-muted-foreground hover:bg-muted"><LogOut size={15}/>Leave room</button></aside>
    </div>
  </main>
}

function Lobby({ state, invite, busy, isHost, onReady, onStart, onLeave, onMode }: { state: RoomState; invite: string; busy: boolean; isHost: boolean; onReady: (ready: boolean) => void; onStart: () => void; onLeave: () => void; onMode: (mode: NavigationMode) => void }) {
  return <div className="space-y-4 pb-3 sm:space-y-5">
    {isHost && state.room.studyType !== "theory" && <NavigationModeControl value={state.room.navigationMode} busy={busy} onChange={onMode}/>}
    <section className="rounded-3xl border bg-card p-4 shadow-sm sm:p-6"><div className="flex flex-col gap-4 sm:flex-row sm:items-center"><div className="flex min-w-0 flex-1 items-center gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary"><ShieldCheck size={20}/></span><div className="min-w-0"><p className="text-xs font-semibold text-muted-foreground">Invite with room PIN</p><p className="font-mono text-2xl font-black tracking-[0.16em] text-foreground">{state.room.pin}</p></div></div><button onClick={() => navigator.clipboard.writeText(invite)} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-primary/25 bg-primary/5 px-4 text-sm font-bold text-primary transition hover:bg-primary/10 sm:w-auto"><Copy size={16}/>Copy invite link</button></div></section>

    <section className="rounded-3xl border bg-card p-4 shadow-sm sm:p-6"><div className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary"><Users size={18}/></span><div><h2 className="font-bold">Participants</h2><p className="text-xs text-muted-foreground">Everyone can join with the six-digit PIN</p></div><span className="ml-auto rounded-full bg-muted px-3 py-1 text-xs font-bold">{state.room.memberCount}/10</span></div><div className="mt-4 grid gap-2.5 sm:grid-cols-2">{state.members.map(member => <div key={member.userId} className="flex min-h-16 items-center gap-3 rounded-2xl border bg-background/60 p-3"><Avatar member={member}/><div className="min-w-0 flex-1"><div className="flex min-w-0 items-center gap-1.5"><p className="truncate text-sm font-bold">{member.name}</p>{member.role === "host" && <span title="Host" className="shrink-0 text-amber-500"><Crown size={14}/></span>}{member.isGuest && <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[9px] font-bold uppercase text-muted-foreground">Guest</span>}</div><p className={`mt-0.5 text-xs ${member.connectionStatus === "online" && member.ready ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}`}>{member.connectionStatus === "online" ? member.ready ? "Ready to begin" : member.role === "host" ? "Hosting room" : "Waiting to get ready" : member.connectionStatus}</p></div>{member.ready && <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600"><Check size={15}/></span>}</div>)}</div></section>

    <section className="sticky bottom-3 z-20 rounded-2xl border bg-card/95 p-3 shadow-xl backdrop-blur sm:static sm:rounded-3xl sm:p-4 sm:shadow-sm"><div className="flex flex-col gap-2 sm:flex-row">{!isHost && <button disabled={busy} onClick={() => onReady(!state.viewer?.ready)} className="min-h-12 w-full flex-1 rounded-xl bg-primary px-5 font-bold text-primary-foreground shadow-sm disabled:opacity-50">{busy ? "Updating…" : state.viewer?.ready ? "I'm not ready" : "I'm ready"}</button>}{isHost && <button disabled={busy} onClick={onStart} className="flex min-h-12 w-full flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-5 font-bold text-primary-foreground shadow-sm disabled:cursor-not-allowed disabled:opacity-45"><Play size={17} fill="currentColor"/>{busy ? "Starting…" : "Start session"}</button>}<button onClick={onLeave} className="min-h-12 w-full rounded-xl border px-5 font-semibold text-muted-foreground hover:bg-muted sm:w-auto">Leave room</button></div>{!isHost && <p className="mt-2 text-center text-xs text-muted-foreground">Mark yourself ready while the host prepares the session.</p>}</section>
  </div>
}

function NavigationModeControl({ value, busy, onChange }: { value: NavigationMode; busy: boolean; onChange: (mode: NavigationMode) => void }) {
  return <label className="relative block w-full md:max-w-xs"><span className="sr-only">Host navigation mode</span><SlidersHorizontal size={16} className="pointer-events-none absolute left-4 top-1/2 z-10 -translate-y-1/2 text-primary"/><select disabled={busy} value={value} onChange={event => onChange(event.target.value as NavigationMode)} className="h-11 w-full appearance-none rounded-full border bg-card pl-11 pr-10 text-sm font-semibold outline-none transition hover:border-primary/40 focus:border-primary focus:ring-4 focus:ring-primary/10 disabled:opacity-50"><option value="host_paced">Host · Default pace</option><option value="browse_ahead">Host · Browse ahead</option><option value="answer_ahead">Host · Answer ahead</option><option value="anyone_advances">Host · Anyone advances</option></select><ChevronDown size={15} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground"/></label>
}

function Question({ state, reveal, eligible, selected, busy, onSelect, onSubmit, isHost, onClose, onNext, onToggleFlag, onNavigate, onMode }: { state: RoomState; reveal: boolean; eligible: boolean; selected: string | string[] | null; busy: boolean; onSelect: (answer: string | string[]) => void; onSubmit: () => void; isHost: boolean; onClose: () => void; onNext: () => void; onToggleFlag: () => void; onNavigate: (position: number) => void; onMode: (mode: NavigationMode) => void }) {
  const question = state.question
  if (!question) return <div className="rounded-3xl border bg-card p-8">Waiting for the current question…</div>
  const canAnswer = state.room.isLiveQuestion ? state.room.phase === "question_open" : state.room.viewedQuestionIndex > state.room.currentQuestionIndex && state.room.navigationMode === "answer_ahead"
  const selection = Array.isArray(selected) ? selected : selected ? [selected] : []
  const flagged = state.viewerFlags.includes(state.room.viewedQuestionIndex)
  const choose = (id: string) => { if (state.answerState.submitted || reveal || !eligible || !canAnswer) return; onSelect(question.multiple ? (selection.includes(id) ? selection.filter(value => value !== id) : [...selection, id]) : id) }
  return <div className="space-y-3 sm:space-y-5">{isHost && <NavigationModeControl key={question.roomQuestionId} value={state.room.navigationMode} busy={busy} onChange={onMode}/>}<section id="group-study-question-card" className="scroll-mt-20 rounded-2xl border border-border/70 bg-card/95 p-4 shadow-[0_18px_55px_-40px_rgba(0,0,0,0.55)] ring-1 ring-foreground/[0.03] sm:rounded-3xl sm:p-8"><div className="flex items-center justify-between gap-3"><QuestionNavigator state={state} onNavigate={onNavigate}/><div className="flex min-w-0 items-center gap-2">{question.subject && <span className="max-w-24 truncate rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-bold text-primary sm:max-w-40 sm:px-3 sm:text-[11px]">{question.subject}</span>}<button type="button" disabled={busy} onClick={onToggleFlag} aria-pressed={flagged} className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition ${flagged ? "border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300" : "border-border/70 text-muted-foreground hover:border-amber-500/40 hover:bg-amber-500/5 hover:text-foreground"}`}><Flag size={14} fill={flagged ? "currentColor" : "none"}/>{flagged ? "Flagged" : "Flag"}</button></div></div>{!state.room.isLiveQuestion && <button onClick={() => onNavigate(state.room.currentQuestionIndex)} className="mt-3 text-sm font-bold text-primary">Return to live question</button>}{question.multiple && <div className="mt-3"><span className="rounded-full bg-muted px-3 py-1 text-[11px] font-semibold text-muted-foreground">Select all that apply</span></div>}{question.contextContent && <div className="mt-4 whitespace-pre-wrap rounded-xl border border-border/50 bg-muted/45 p-3 text-sm leading-6 sm:mt-5 sm:rounded-2xl sm:p-4">{question.contextContent}</div>}<MediaGallery media={question.media?.filter(item => item.placement === "stem")} legacy={question.mediaBase64}/><p className="mt-4 whitespace-pre-wrap text-base font-semibold leading-6 text-foreground sm:mt-5 sm:text-lg sm:leading-7">{question.vignette}</p><div className="mt-4 space-y-2.5 sm:mt-6 sm:space-y-3">{question.options.map(option => { const chosen = selection.includes(option.id); const correct = reveal && (Array.isArray(question.correctAnswer) ? question.correctAnswer.includes(option.id) : question.correctAnswer === option.id); return <button key={option.id} disabled={state.answerState.submitted || reveal || !eligible || !canAnswer} onClick={() => choose(option.id)} className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left shadow-sm transition sm:rounded-2xl sm:p-4 ${correct ? "border-emerald-500 bg-emerald-500/10" : chosen ? "border-primary bg-primary/10 ring-1 ring-primary/20" : "border-border/70 bg-background/60 hover:-translate-y-0.5 hover:border-primary/35 hover:bg-card hover:shadow-md"} disabled:cursor-default disabled:translate-y-0`}><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-black transition ${correct ? "bg-emerald-500 text-white" : chosen ? "bg-primary text-primary-foreground shadow-sm" : "border bg-card text-muted-foreground"}`}>{option.id}</span><span className="min-w-0 flex-1 pt-1.5 text-sm leading-5">{option.text}</span></button>})}</div>{!reveal && eligible && canAnswer && !state.answerState.submitted && <button disabled={busy || selection.length === 0} onClick={onSubmit} className="mt-4 h-11 w-full rounded-xl bg-primary font-bold text-primary-foreground shadow-md shadow-primary/15 transition hover:-translate-y-0.5 hover:shadow-lg disabled:translate-y-0 disabled:opacity-45 sm:mt-6 sm:h-12">Lock answer</button>}{!reveal && canAnswer && state.answerState.submitted && <div className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-primary/15 bg-primary/10 p-3 font-semibold text-primary sm:mt-6 sm:p-4"><Check size={18}/>Answer submitted</div>}{!reveal && state.room.isLiveQuestion && isHost && state.room.timerSeconds === null && <button onClick={onClose} className="mt-3 h-11 w-full rounded-xl border font-bold transition hover:bg-muted">Close answering</button>}</section>{reveal && <GroupReveal state={state} onNext={onNext} canAdvance={isHost || state.room.navigationMode === "anyone_advances"}/>}</div>
}

function QuestionNavigator({ state, onNavigate }: { state: RoomState; onNavigate: (position: number) => void }) {
  return <details className="group relative min-w-0"><summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-xl px-2 py-2 text-xs font-bold uppercase tracking-widest text-primary transition hover:bg-primary/10"><span>Question {state.room.viewedQuestionIndex + 1} of {state.room.questionCount}</span><ChevronDown size={15} className="shrink-0 transition group-open:rotate-180"/></summary><nav aria-label="Question navigator" className="absolute left-0 top-full z-20 mt-2 flex w-[min(22rem,calc(100vw-3rem))] flex-wrap gap-2 rounded-2xl border bg-card p-4 shadow-xl">{Array.from({ length: state.room.questionCount }, (_, position) => { const live = position === state.room.currentQuestionIndex; const viewed = position === state.room.viewedQuestionIndex; const past = position < state.room.currentQuestionIndex; const answered = state.viewerAnsweredQuestions.includes(position); const locked = position > state.room.currentQuestionIndex && ["host_paced", "anyone_advances"].includes(state.room.navigationMode); const flagged = state.viewerFlags.includes(position); return <button key={position} type="button" disabled={locked} onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); onNavigate(position) }} aria-current={viewed ? "step" : undefined} aria-label={`Question ${position + 1}${flagged ? ", flagged" : ""}${answered ? ", answered" : ""}${live ? ", group is here" : ""}`} className={`relative flex h-10 w-10 items-center justify-center rounded-xl border text-sm font-bold disabled:opacity-35 ${live ? "ring-2 ring-emerald-500 ring-offset-1 ring-offset-card" : ""} ${viewed ? "border-primary bg-primary text-primary-foreground" : answered ? "border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : live ? "border-primary text-primary" : past ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-background text-muted-foreground"}`}>{position + 1}{live && <span aria-hidden="true" className="absolute -left-1.5 -top-1.5 h-3 w-3 animate-pulse rounded-full border-2 border-card bg-emerald-500"/>}{flagged && <Flag size={10} fill="currentColor" className="absolute -right-1 -top-1 rounded-full bg-amber-500 p-0.5 text-white"/>}</button> })}<span className="mt-2 flex w-full items-center gap-2 border-t pt-3 text-[11px] font-semibold text-muted-foreground"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500"/>Group is currently here</span></nav></details>
}

function GroupReveal({ state, onNext, canAdvance }: { state: RoomState; onNext: () => void; canAdvance: boolean }) {
  const explanation = state.question?.explanation
  const total = (state.answerState.correctCount ?? 0) + (state.answerState.incorrectCount ?? 0)
  return <section className="rounded-3xl border bg-card p-5 shadow-sm sm:p-8">
    <div className="flex items-center gap-3"><span className={`flex h-10 w-10 items-center justify-center rounded-xl ${state.answerState.isCorrect ? "bg-emerald-500" : "bg-rose-500"} text-white`}>{state.answerState.isCorrect ? <Check/> : <X/>}</span><div><h2 className="font-black">{state.answerState.submitted ? state.answerState.isCorrect ? "Correct" : "Not quite" : "Joined after answering"}</h2><p className="text-xs text-muted-foreground">{state.viewer?.isGuest ? "Guest participation" : `+${state.answerState.npEarned} NP this question`}</p></div></div>
    {explanation && <div className="mt-6 space-y-4 rounded-2xl bg-muted/50 p-5"><h3 className="font-bold">Explanation</h3>{explanation.objective && <p className="text-sm"><strong>Objective:</strong> {explanation.objective}</p>}<p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{explanation.details}</p>{explanation.incorrectReasoning && <p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground"><strong className="text-foreground">Why the alternatives are wrong:</strong> {explanation.incorrectReasoning}</p>}<MediaGallery media={state.question?.media?.filter(item => item.placement === "explanation")}/></div>}
    {state.room.isLiveQuestion && <><div className="mt-5 grid grid-cols-3 gap-2 text-center"><Stat label="Correct" value={state.answerState.correctCount ?? 0}/><Stat label="Incorrect" value={state.answerState.incorrectCount ?? 0}/><Stat label="Unanswered" value={state.answerState.unansweredCount ?? 0}/></div>{state.question?.options.map(option => <div key={option.id} className="mt-3"><div className="mb-1 flex justify-between text-xs"><span>{option.id}. {option.text}</span><span>{total ? Math.round(((state.answerState.optionCounts?.[option.id] ?? 0) / total) * 100) : 0}%</span></div><div className="h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${total ? ((state.answerState.optionCounts?.[option.id] ?? 0) / total) * 100 : 0}%` }}/></div></div>)}</>}
    {state.room.isLiveQuestion && (canAdvance ? <button onClick={onNext} className="mt-4 h-12 w-full rounded-xl bg-primary font-bold text-primary-foreground">{state.room.currentQuestionIndex + 1 >= state.room.questionCount ? "Finish session" : "Next question"}</button> : <p className="mt-6 text-center text-sm text-muted-foreground">Discussion is open. Waiting for someone with permission to continue.</p>)}
  </section>
}

function GroupFinalResults({ state }: { state: RoomState }) {
  const [review, setReview] = useState<"all" | "missed" | null>(null)
  const leaders = state.members.filter(member => member.rank === 1)
  const answered = state.members.reduce((sum, member) => sum + member.questionsAttempted, 0)
  const correct = state.members.reduce((sum, member) => sum + member.correctAnswers, 0)
  const visible = review === "missed" ? state.finalReview.filter(item => item.isCorrect === false) : state.finalReview
  return <div className="space-y-5"><section className="rounded-3xl border bg-gradient-to-br from-primary/15 via-card to-card p-7 text-center shadow-sm"><Trophy className="mx-auto text-amber-500" size={42}/><p className="mt-4 text-xs font-bold uppercase tracking-widest text-primary">Session complete</p><h1 className="mt-2 text-3xl font-black">{leaders.length > 1 ? "Tied leaders" : "Group Study winner"}</h1><p className="mt-2 text-muted-foreground">{leaders.map(member => member.name).join(" & ")}</p><div className="mx-auto mt-6 grid max-w-xl grid-cols-3 gap-3"><Stat label="Participants" value={state.members.length}/><Stat label="Questions" value={state.room.questionCount}/><Stat label="Group accuracy" value={`${answered ? Math.round(correct * 100 / answered) : 0}%`}/></div></section><section className="rounded-3xl border bg-card p-6"><h2 className="font-bold">Your results</h2><div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4"><Stat label="Position" value={`#${state.viewer?.rank ?? "—"}`}/><Stat label="Correct" value={state.viewer?.correctAnswers ?? 0}/><Stat label="Accuracy" value={`${state.viewer?.accuracy ?? 0}%`}/><Stat label="Room score" value={state.viewer?.roomScore ?? 0}/></div><div className="mt-6 grid gap-2 sm:grid-cols-2"><button onClick={() => setReview(review === "all" ? null : "all")} className="h-10 rounded-xl border text-sm font-semibold">Review questions</button><button onClick={() => setReview(review === "missed" ? null : "missed")} className="h-10 rounded-xl border text-sm font-semibold">Review missed</button></div>{review && <div className="mt-4 space-y-3">{visible.map(item => <details key={item.roomQuestionId} className="rounded-xl border p-3"><summary className="cursor-pointer text-sm font-semibold">Q{item.position+1} · {item.isCorrect ? "Correct" : item.isCorrect === false ? "Incorrect" : "Not eligible"}</summary><p className="mt-3 whitespace-pre-wrap text-sm">{item.question.vignette}</p></details>)}</div>}<div className="mt-6 grid gap-3 sm:grid-cols-2"><Link href="/" className="flex h-11 items-center justify-center rounded-xl border font-semibold">Return to MCQ dashboard</Link><Link href="/group-study" className="flex h-11 items-center justify-center rounded-xl bg-primary font-semibold text-primary-foreground">Create another room</Link></div></section></div>
}

function Reveal({ state, onNext, isHost, onBookmark, onRevision }: { state: RoomState; onNext: () => void; isHost: boolean; onBookmark: () => void; onRevision: () => void }) { const explanation = state.question?.explanation; const total = (state.answerState.correctCount ?? 0) + (state.answerState.incorrectCount ?? 0); return <section className="rounded-3xl border bg-card p-5 shadow-sm sm:p-8"><div className="flex items-center gap-3"><span className={`flex h-10 w-10 items-center justify-center rounded-xl ${state.answerState.isCorrect ? "bg-emerald-500 text-white" : "bg-rose-500 text-white"}`}>{state.answerState.isCorrect ? <Check/> : <X/>}</span><div><h2 className="font-black">{state.answerState.submitted ? state.answerState.isCorrect ? "Correct" : "Not quite" : "Joined after answering"}</h2><p className="text-xs text-muted-foreground">{state.viewer?.isGuest ? "Guest participation" : `+${state.answerState.npEarned} NP this question`}</p></div></div><div className="mt-5 grid grid-cols-3 gap-2 text-center"><Stat label="Correct" value={state.answerState.correctCount ?? 0}/><Stat label="Incorrect" value={state.answerState.incorrectCount ?? 0}/><Stat label="Unanswered" value={state.answerState.unansweredCount ?? 0}/></div>{state.question?.options.map(option => <div key={option.id} className="mt-3"><div className="mb-1 flex justify-between text-xs"><span>{option.id}. {option.text}</span><span>{total ? Math.round(((state.answerState.optionCounts?.[option.id] ?? 0) / total) * 100) : 0}%</span></div><div className="h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${total ? ((state.answerState.optionCounts?.[option.id] ?? 0) / total) * 100 : 0}%` }}/></div></div>)}{explanation && <div className="mt-6 space-y-4 rounded-2xl bg-muted/50 p-5"><h3 className="font-bold">Explanation</h3>{explanation.objective && <p className="text-sm"><strong>Objective:</strong> {explanation.objective}</p>}<p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{explanation.details}</p>{explanation.incorrectReasoning && <p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground"><strong className="text-foreground">Why the alternatives are wrong:</strong> {explanation.incorrectReasoning}</p>}<MediaGallery media={state.question?.media?.filter(item => item.placement === "explanation")}/></div>}{!state.viewer?.isGuest && <div className="mt-4 grid grid-cols-2 gap-2"><button onClick={onBookmark} className="h-10 rounded-xl border text-sm font-semibold">Bookmark</button><button onClick={onRevision} className="h-10 rounded-xl border text-sm font-semibold">Add to revision</button></div>}{isHost ? <button onClick={onNext} className="mt-4 h-12 w-full rounded-xl bg-primary font-bold text-primary-foreground">{state.room.currentQuestionIndex + 1 >= state.room.questionCount ? "Finish session" : "Next question"}</button> : <p className="mt-6 text-center text-sm text-muted-foreground">Discussion is open. Waiting for the host to continue.</p>}</section> }

function FinalResults({ state, onAddMissed }: { state: RoomState; onAddMissed: () => void }) { const [review, setReview] = useState<"all" | "missed" | null>(null); const leaders = state.members.filter(member => member.rank === 1); const answered = state.members.reduce((sum, member) => sum + member.questionsAttempted, 0); const correct = state.members.reduce((sum, member) => sum + member.correctAnswers, 0); const difficult = [...state.finalReview].sort((a,b) => (a.answerCount ? a.correctCount/a.answerCount : 1)-(b.answerCount ? b.correctCount/b.answerCount : 1)).slice(0,3); const divided = state.finalReview.filter(item => item.answerCount > 1 && item.correctCount > 0 && item.correctCount < item.answerCount); const visible = review === "missed" ? state.finalReview.filter(item => item.isCorrect === false) : state.finalReview; return <div className="space-y-5"><section className="rounded-3xl border bg-gradient-to-br from-primary/15 via-card to-card p-7 text-center shadow-sm"><Trophy className="mx-auto text-amber-500" size={42}/><p className="mt-4 text-xs font-bold uppercase tracking-widest text-primary">Session complete</p><h1 className="mt-2 text-3xl font-black">{leaders.length > 1 ? "Tied leaders" : "Group Study winner"}</h1><p className="mt-2 text-muted-foreground">{leaders.map(member => member.name).join(" & ")}</p><div className="mx-auto mt-6 grid max-w-xl grid-cols-3 gap-3"><Stat label="Participants" value={state.room.memberCount}/><Stat label="Questions" value={state.room.questionCount}/><Stat label="Group accuracy" value={`${answered ? Math.round(correct * 100 / answered) : 0}%`}/></div></section><section className="rounded-3xl border bg-card p-6"><h2 className="font-bold">Your results</h2><div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4"><Stat label="Position" value={`#${state.viewer?.rank ?? "—"}`}/><Stat label="Eligible" value={state.viewer?.eligibleQuestions ?? 0}/><Stat label="Correct" value={state.viewer?.correctAnswers ?? 0}/><Stat label="Accuracy" value={`${state.viewer?.accuracy ?? 0}%`}/><Stat label="Unanswered" value={state.viewer?.eligibleUnanswered ?? 0}/><Stat label="Best streak" value={state.viewer?.highestStreak ?? 0}/><Stat label="Room score" value={state.viewer?.roomScore ?? 0}/><Stat label="NP earned" value={state.viewer?.sessionNpEarned ?? 0}/></div><div className="mt-6 grid gap-2 sm:grid-cols-3"><button onClick={() => setReview(review === "all" ? null : "all")} className="h-10 rounded-xl border text-sm font-semibold">Review questions</button><button onClick={() => setReview(review === "missed" ? null : "missed")} className="h-10 rounded-xl border text-sm font-semibold">Review missed</button><button onClick={onAddMissed} className="h-10 rounded-xl border text-sm font-semibold">Add missed to revision</button></div>{review && <div className="mt-4 space-y-3">{visible.map(item => <details key={item.roomQuestionId} className="rounded-xl border p-3"><summary className="cursor-pointer text-sm font-semibold">Q{item.position+1} · {item.isCorrect ? "Correct" : item.isCorrect === false ? "Incorrect" : "Not eligible"}</summary><p className="mt-3 whitespace-pre-wrap text-sm">{item.question.vignette}</p><p className="mt-2 text-xs text-muted-foreground">Correct: {Array.isArray(item.question.correctAnswer) ? item.question.correctAnswer.join(", ") : item.question.correctAnswer}</p></details>)}</div>}<div className="mt-5 grid gap-3 sm:grid-cols-2"><div className="rounded-xl bg-muted/50 p-3"><p className="text-xs font-bold uppercase text-muted-foreground">Most difficult</p><p className="mt-1 text-sm">{difficult.map(item => `Q${item.position+1}`).join(", ") || "—"}</p></div><div className="rounded-xl bg-muted/50 p-3"><p className="text-xs font-bold uppercase text-muted-foreground">Divided answers</p><p className="mt-1 text-sm">{divided.map(item => `Q${item.position+1}`).join(", ") || "None"}</p></div></div><div className="mt-6 grid gap-3 sm:grid-cols-2"><Link href="/" className="flex h-11 items-center justify-center rounded-xl border font-semibold">Return to MCQ dashboard</Link><Link href="/group-study" className="flex h-11 items-center justify-center rounded-xl bg-primary font-semibold text-primary-foreground">Create another room</Link></div></section></div> }

function Leaderboard({ members }: { members: Member[] }) { return <div className="space-y-2">{members.map(member => <div key={member.userId} className="rounded-2xl border p-3"><div className="flex items-center gap-3"><span className="w-6 text-center text-sm font-black">{member.rank}</span><Avatar member={member}/><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{member.name}{member.role === "host" && <span className="text-primary"> · Host</span>}{member.isGuest && <span className="ml-1 rounded-full bg-muted px-1.5 py-0.5 text-[8px] uppercase text-muted-foreground">Guest</span>}</p><p className="text-[11px] text-muted-foreground">Joined Q{(member.firstEligibleQuestion ?? 0) + 1}</p></div><div className="text-right"><p className="text-sm font-black">{member.correctAnswers}✓</p><p className="text-[10px] text-muted-foreground">{member.accuracy}%</p></div></div><details className="mt-2"><summary className="flex cursor-pointer items-center justify-center gap-1 text-[10px] font-semibold text-muted-foreground">Details <ChevronDown size={11}/></summary><div className="mt-2 grid grid-cols-4 gap-1 text-center"><Mini label="Tried" value={member.questionsAttempted}/><Mini label="Missed" value={member.incorrectAnswers}/><Mini label="Streak" value={member.currentStreak}/><Mini label={member.isGuest ? "Score" : "NP"} value={member.isGuest ? member.roomScore : member.sessionNpEarned}/></div></details></div>)}</div> }
function Avatar({ member }: { member: Member }) { return member.avatar ? <img src={member.avatar} alt="" className="h-9 w-9 rounded-xl object-cover"/> : <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-xs font-black text-primary">{member.name.slice(0, 2).toUpperCase()}</span> }
function Stat({ label, value }: { label: string; value: string | number }) { return <div className="rounded-2xl bg-muted/60 p-3"><p className="text-lg font-black tabular-nums">{value}</p><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p></div> }
function Mini({ label, value }: { label: string; value: number }) { return <div className="rounded-lg bg-muted/60 p-1.5"><p className="font-bold">{value}</p><p className="text-[9px] text-muted-foreground">{label}</p></div> }
function MediaGallery({ media = [], legacy }: { media?: QuestionMedia[]; legacy?: string | null }) { const items = [...media].sort((a,b) => a.sortOrder-b.sortOrder); return <>{legacy && <img src={legacy} alt="Clinical question image" className="mt-4 max-h-96 w-full rounded-2xl bg-muted object-contain"/>}{items.map(item => <figure key={item.id} className="mt-4"><img src={item.url} alt={item.alt} className="max-h-96 w-full rounded-2xl bg-muted object-contain"/>{item.caption && <figcaption className="mt-1 text-center text-xs text-muted-foreground">{item.caption}</figcaption>}</figure>)}</> }
