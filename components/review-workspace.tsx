"use client"

import { useRef, useState, useEffect } from "react"
import { BookOpen, ChevronDown, ChevronLeft, ChevronRight, Check, Palette, X } from "lucide-react"
import { AppearanceModal } from "@/components/appearance-modal"
import { useQuestionKeyboardNavigation } from "@/hooks/use-question-keyboard-navigation"
import { useApp } from "@/contexts/app-context"
import { useQuestions } from "@/contexts/questions-context"
import { ModuleLibrary } from "@/components/module-library"
import { QuantityModal } from "@/components/quantity-modal"
import { Modal } from "@/components/ui/modal"
import { RichText } from "@/components/rich-text"
import { parseReviewSession, visitReviewQuestion, type ReviewSession } from "@/lib/review-session"
import type { Question, QuestionMedia } from "@/lib/types"

function Media({ items }: { items: QuestionMedia[] }) {
  return <div className="space-y-3">{[...items].sort((a, b) => a.sortOrder - b.sortOrder).map(item =>
    <figure key={item.id}><img src={item.url} alt={item.alt || "Question image"} className="max-h-80 w-full rounded-xl object-contain" />
      {item.caption && <figcaption className="mt-1 text-xs text-muted-foreground">{item.caption}</figcaption>}</figure>)}</div>
}

export function ReviewWorkspace({ onExit, initialReview, onInitialReviewLoaded, resumeOnOpen = false, onResumeRequested }: { onExit: () => void; onInitialReviewLoaded?: () => void; resumeOnOpen?: boolean; onResumeRequested?: () => void; initialReview?: { session: ReviewSession; questions: Question[] } | null }) {
  const { user, progress, saveReviewSession, flushProgress } = useApp()
  const { loadQuestionSet, loadQuestionsByIds } = useQuestions()
  const owner = useRef(user?.uid)
  owner.current = user?.uid
  const [pending, setPending] = useState<{ module: string; discipline: string | null; questions: Question[] } | null>(null)
  const [active, setActive] = useState<{ session: ReviewSession; questions: Question[] } | null>(null)
  const [themeOpen, setThemeOpen] = useState(false)
  const [resuming, setResuming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [exitOpen, setExitOpen] = useState(false)
  const [navigator, setNavigator] = useState(false)
  const [explanationOpen, setExplanationOpen] = useState(true)
  const saved = user ? parseReviewSession(JSON.stringify(progress.savedReviewSession ?? null), user.uid) : null
  const button = "rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-40"

  useEffect(() => { setActive(null); setPending(null); setError(""); setNotice(""); setExplanationOpen(true); setNavigator(false) }, [user?.uid])
  useEffect(() => {
    if (!initialReview || initialReview.session.userId !== user?.uid) return
    setActive(initialReview)
    onInitialReviewLoaded?.()
    setExplanationOpen(true)
    setNavigator(window.matchMedia("(min-width: 1024px)").matches)
  }, [initialReview, user?.uid, onInitialReviewLoaded])
  const requestedResume = useRef(false)
  useEffect(() => {
    if (!resumeOnOpen) { requestedResume.current = false; return }
    if (!saved || requestedResume.current) return
    requestedResume.current = true
    void resume()
    onResumeRequested?.()
  }, [resumeOnOpen, user?.uid, progress.savedReviewSession, onResumeRequested])
  useEffect(() => {
    if (active) document.getElementById("review-question-scroll")?.scrollTo({ top: 0 })
  }, [active?.session.currentIndex])

  async function prepare(config: { module: string; discipline: string | null }) {
    const uid = user?.uid
    setBusy(true); setError(""); setNotice("")
    try {
      const questions = await loadQuestionSet(config)
      if (owner.current !== uid) return
      if (!questions.length) throw new Error("No questions are available in this selection.")
      setPending({ ...config, questions })
    } catch (e) { if (owner.current === uid) setError(e instanceof Error ? e.message : "Could not load questions.") }
    finally { if (owner.current === uid) setBusy(false) }
  }

  function start(questions: Question[]) {
    if (!pending || !user || !questions.length) return
    if (questions.length > 5000) { setError("Choose up to 5,000 questions per review."); setPending(null); return }
    const session: ReviewSession = { version: 1, userId: user.uid, module: pending.module,
      discipline: pending.discipline, questionIds: questions.map(q => q.id), currentIndex: 0,
      viewedIds: [questions[0].id], gamificationEnabled: false, updatedAt: Date.now(), rewardId: crypto.randomUUID() }
    saveReviewSession(session); setActive({ session, questions }); setPending(null)
    setExplanationOpen(true); setNavigator(window.matchMedia("(min-width: 1024px)").matches)
  }

  async function resume() {
    if (!saved || !user) return
    const uid = user.uid
    setResuming(true)
    setBusy(true); setError(""); setNotice("")
    try {
      const questions: Question[] = []
      for (let i = 0; i < saved.questionIds.length; i += 500) {
        try {
          questions.push(...await loadQuestionsByIds(saved.questionIds.slice(i, i + 500)))
        } catch (error) {
          const cached = await loadQuestionSet({ module: saved.module, discipline: saved.discipline })
          if (!cached.length) throw error
          questions.push(...cached)
          break
        }
      }
      if (owner.current !== uid) return
      const byId = new Map(questions.map(q => [q.id, q]))
      const ordered = saved.questionIds.map(id => byId.get(id))
      if (ordered.some(q => !q)) throw new Error("Some saved questions are unavailable. Your progress is still saved; retry when they are available.")
      const session = visitReviewQuestion({ ...saved, rewardId: saved.rewardId ?? crypto.randomUUID() }, saved.currentIndex)
      saveReviewSession(session); setActive({ session, questions: ordered as Question[] })
      setExplanationOpen(true); setNavigator(window.matchMedia("(min-width: 1024px)").matches)
    } catch (e) { if (owner.current === uid) setError(e instanceof Error ? e.message : "Could not resume review.") }
    finally { if (owner.current === uid) { setBusy(false); setResuming(false) } }
  }

  function navigate(index: number) {
    if (!active || busy) return
    const session = visitReviewQuestion(active.session, index)
    setActive({ ...active, session }); saveReviewSession(session)
    if (!window.matchMedia("(min-width: 1024px)").matches) setNavigator(false)
  }

  async function leave(finish = false, discard = false) {
    if (!active || busy) return
    const uid = user?.uid
    setBusy(true)
    let award: { np: number; xp: number } | null = null
    if (finish && user?.role === "user" && active.session.rewardId) {
      const checkpointSaved = await flushProgress()
      if (checkpointSaved) {
        try {
          const response = await fetch("/api/economy/review-reward", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rewardId: active.session.rewardId }),
          })
          if (response.ok) award = await response.json()
        } catch { /* A review can still be completed locally. */ }
      }
    }
    if (owner.current !== uid) return
    saveReviewSession(finish || discard ? null : active.session)
    const synced = await flushProgress()
    if (owner.current !== uid) return
    setBusy(false); setActive(null); setNavigator(false); setExitOpen(false)
    if (finish) setNotice(award && (award.np || award.xp)
      ? `Review complete. +${award.np} NP · +${award.xp} XP`
      : "Review complete!")
    else if (user?.role === "user" && !synced) {
      window.alert(discard ? "Discarded on this device. Account sync will retry when connected." : "Saved on this device. Account sync will retry when connected.")
      onExit()
    }
    else onExit()
  }

  useQuestionKeyboardNavigation({ enabled: Boolean(active) && !busy && !exitOpen && !themeOpen, onPrevious: () => { if (active && active.session.currentIndex > 0) navigate(active.session.currentIndex - 1) }, onNext: () => { if (active && active.session.currentIndex + 1 < active.questions.length) navigate(active.session.currentIndex + 1) } })

  if (!active && ((resumeOnOpen && saved) || resuming)) return <div className="fixed inset-0 z-[90] flex items-center justify-center bg-background"><p role="status" className="font-semibold text-muted-foreground">Resuming review…</p></div>

  if (!active) return <div className="space-y-5">
    
    {notice && <p role="status" className="rounded-xl bg-primary/10 p-4 text-sm">{notice}</p>}
    {error && <p role="alert" className="rounded-xl bg-destructive/10 p-4 text-sm">{error}</p>}
    {busy && <p role="status">Loading questions…</p>}
    <ModuleLibrary compact onReadyForQuiz={prepare} afterControls={saved ? (
      <section aria-label="Saved review" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Continue review</h2>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{saved.module}{saved.discipline ? " · " + saved.discipline : ""} · {saved.currentIndex + 1}/{saved.questionIds.length}</p>
        </div>
        <button type="button" disabled={busy} onClick={resume} className="shrink-0 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40">{busy ? "Loading…" : "Resume review"}</button>
      </section>
    ) : null} />
    <QuantityModal open={pending !== null} label={pending?.discipline ?? pending?.module ?? ""} sublabel={pending?.discipline ? pending.module : undefined}
      questions={pending?.questions ?? []} review onClose={() => setPending(null)} onStart={start} />
  </div>

  const { session, questions } = active
  const question = questions[session.currentIndex]
  const correct = new Set(Array.isArray(question.correctAnswer) ? question.correctAnswer : question.correctAnswer ? [question.correctAnswer] : [])
  return <div className="fixed inset-0 z-[90] flex flex-col bg-background">
    <header className="flex shrink-0 items-center gap-2 border-b border-border bg-card px-3 py-1 sm:px-4">
      <button type="button" onClick={() => setThemeOpen(true)} aria-label="Appearance" title="Appearance" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"><Palette size={18} aria-hidden="true" /></button>
      <div className="h-5 w-px bg-border" />
      <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
        <BookOpen size={15} className="shrink-0 text-primary" aria-hidden="true" />
        <span className="truncate text-sm font-semibold">{session.module}{session.discipline ? " · " + session.discipline : ""}</span>
        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">Review</span>
      </div>
      <button type="button" onClick={() => { setNavigator(false); setExitOpen(true) }} disabled={busy} aria-label="Exit review" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"><X size={18} aria-hidden="true" /></button>
    </header>
    <div className="relative flex min-h-0 flex-1">
      {navigator && <button type="button" aria-label="Close question navigator" onClick={() => setNavigator(false)} className="absolute inset-0 z-10 bg-black/40 lg:hidden" />}
      <aside id="review-question-navigator" aria-label="Question navigator" className={(navigator ? "flex" : "hidden") + " absolute inset-x-4 bottom-4 z-20 order-last max-h-[75%] shrink-0 flex-col overflow-y-auto rounded-2xl border border-border bg-card p-4 shadow-xl sm:inset-x-auto sm:right-4 sm:w-80 lg:static lg:w-60 lg:max-h-none lg:rounded-none lg:border-0 lg:border-l lg:shadow-none"}>
        <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-sm font-bold">Question navigator</h2></div>
        <div className="grid grid-cols-4 gap-2">{questions.map((q, i) => <button key={q.id} type="button" aria-label={"Question " + (i + 1)} aria-current={i === session.currentIndex ? "step" : undefined} onClick={() => navigate(i)}
          className={"rounded-lg py-2 text-sm " + (i === session.currentIndex ? "bg-primary text-primary-foreground" : session.viewedIds.includes(q.id) ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground")}>{i + 1}</button>)}</div></aside>
      <main id="review-question-scroll" className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <article className="mx-auto max-w-3xl space-y-5">
          <p className="text-sm font-semibold text-muted-foreground">Question {session.currentIndex + 1} of {questions.length}</p>

          {question.contextContent && <section className="rounded-xl border border-border bg-muted/30 p-4"><RichText content={question.contextContent} /></section>}
          <section className="rounded-2xl border border-border bg-card p-4 sm:p-6"><RichText content={question.vignette} />
            <Media items={(question.media ?? []).filter(m => m.placement === "stem")} />
            {question.mediaBase64 && <img src={question.mediaBase64} alt="Question image" className="mt-4 h-auto w-full rounded-lg border border-border object-contain md:max-h-80 md:w-auto md:max-w-full" />}
          </section>
          <div role="list" aria-label="Revealed answers" className="space-y-3">{question.options.map(option => <div role="listitem" key={option.id} className={"flex gap-3 rounded-xl border p-4 " + (correct.has(option.id) ? "border-success/50 bg-success/25 dark:bg-success/30" : "border-border bg-card")}>
            <span className="font-bold">{option.id}.</span><div className="min-w-0 flex-1"><RichText content={option.text} />
              <Media items={[...(option.media ?? []), ...(question.media ?? []).filter(m => m.placement === "option" && m.optionId === option.id)]} />
</div></div>)}</div>
          {!correct.size && <p className="text-sm text-muted-foreground">An answer key is not available for this question.</p>}
          <section className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6">
            <h2><button type="button" onClick={() => setExplanationOpen(!explanationOpen)} aria-expanded={explanationOpen} aria-controls="review-explanation" className="flex min-h-11 w-full items-center justify-between gap-3 text-left font-bold">Explanation<ChevronDown size={18} className={explanationOpen ? "rotate-180" : ""} /></button></h2>
            {explanationOpen && (
              <div id="review-explanation" className="space-y-4">
                {question.explanation ? (
                  <>
                    {question.explanation.objective && (
                      <div>
                        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-primary">Learning objective</h3>
                        <RichText content={question.explanation.objective} />
                      </div>
                    )}
                    {question.explanation.details && <RichText content={question.explanation.details} />}
                    {question.explanation.incorrectReasoning && (
                      <div>
                        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-primary">Why other options are incorrect</h3>
                        <RichText content={question.explanation.incorrectReasoning} />
                      </div>
                    )}
                  </>
                ) : <p className="text-sm text-muted-foreground">An explanation is not available for this question.</p>}
                <Media items={(question.media ?? []).filter(m => m.placement === "explanation")} />
              </div>
            )}
          </section>
        </article>
      </main>
    </div>
    <footer className="relative z-30 grid shrink-0 grid-cols-3 items-center gap-2 border-t border-border bg-card px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:gap-3 md:px-5">
      <button type="button" disabled={busy || session.currentIndex === 0} onClick={() => navigate(session.currentIndex - 1)} className="flex h-12 items-center justify-center gap-1 rounded-xl bg-primary px-1 text-xs font-semibold text-primary-foreground disabled:opacity-40 md:h-11 md:justify-self-start md:gap-1.5 md:border md:border-border md:bg-transparent md:px-4 md:text-sm md:font-medium md:text-foreground md:hover:bg-muted md:active:bg-muted">
        <ChevronLeft size={18} className="shrink-0" aria-hidden="true" /> Previous
      </button>
      <button type="button" onClick={() => setNavigator(open => !open)} aria-expanded={navigator} aria-controls="review-question-navigator" aria-label={navigator ? "Hide question navigator" : "Show question navigator"} className="flex h-12 items-center justify-center gap-1 rounded-xl bg-primary/10 px-1 text-xs font-semibold text-primary md:h-11 md:justify-self-center md:bg-transparent md:px-3 md:text-sm md:text-muted-foreground md:hover:bg-muted md:aria-expanded:bg-muted md:aria-expanded:text-foreground">
        <span className="tabular-nums">Q {session.currentIndex + 1}/{questions.length}</span>
        <ChevronDown size={14} className={navigator ? "rotate-180" : undefined} aria-hidden="true" />
      </button>
      {session.currentIndex === questions.length - 1 ? (
        <button type="button" disabled={busy} onClick={() => { setNavigator(false); void leave(true) }} className="flex h-12 items-center justify-center gap-1 rounded-xl bg-primary px-1 text-xs font-semibold text-primary-foreground hover:opacity-90 active:opacity-80 disabled:opacity-40 md:h-11 md:justify-self-end md:gap-1.5 md:px-5 md:text-sm">
          Finish review <Check size={18} className="hidden md:block" aria-hidden="true" />
        </button>
      ) : (
        <button type="button" disabled={busy} onClick={() => navigate(session.currentIndex + 1)} className="flex h-12 items-center justify-center gap-1 rounded-xl bg-primary px-1 text-xs font-semibold text-primary-foreground hover:opacity-90 active:opacity-80 disabled:opacity-40 md:h-11 md:justify-self-end md:gap-1.5 md:px-5 md:text-sm">
          Next <ChevronRight size={18} className="shrink-0" aria-hidden="true" />
        </button>
      )}
    </footer>
    <AppearanceModal open={themeOpen} onClose={() => setThemeOpen(false)} />
    <Modal open={exitOpen} onClose={() => { if (!busy) setExitOpen(false) }} title="Leave this review?" widthClass="max-w-sm">
      <div className="flex flex-col gap-3">
        <button type="button" disabled={busy} onClick={() => setExitOpen(false)} className={button}>Keep reviewing</button>
        <button type="button" disabled={busy} onClick={() => leave(false)} className={button}>{busy ? "Saving…" : "Save & continue later"}</button>
        <button type="button" disabled={busy} onClick={() => leave(false, true)} className="rounded-xl bg-destructive px-4 py-3 text-sm font-semibold text-destructive-foreground">Discard review</button>
      </div>
    </Modal>
  </div>
}
