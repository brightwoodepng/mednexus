"use client"

import { useState } from "react"
import { Modal } from "@/components/ui/modal"
import { buildCocktail } from "@/lib/modules"
import { ShuffleIcon, ArrowRightIcon, HashIcon } from "@/components/icons"
import type { Question, QuizMode } from "@/lib/types"

interface QuantityModalProps {
  open: boolean
  label: string
  sublabel?: string
  questions: Question[]
  quick?: boolean
  review?: boolean
  mode?: QuizMode
  onClose: () => void
  onStart: (questions: Question[], gamificationEnabled: boolean, lockAnswers: boolean) => void
}

const QUICK_PRESETS = [5, 10, 15, 20, 25, 30, 50, 100, 150] as const
const FOCUS_KEY = "mednexus:trial-focus"
const PRESETS = [10, 20, 50, 75, 100, 150] as const
type Tab = "quantity" | "range"

export function QuantityModal({ open, label, sublabel, questions, mode, quick = false, review = false, onClose, onStart }: QuantityModalProps) {
  const [focusMode, setFocusMode] = useState(() => {
    try { return localStorage.getItem(FOCUS_KEY) === "true" } catch { return false }
  })
  const [tab, setTab] = useState<Tab>("quantity")
  const [lockAnswers, setLockAnswers] = useState(false)

  // — Quantity tab state —
  const [selectedPreset, setSelectedPreset] = useState<number | null>(null)
  const [customValue, setCustomValue] = useState("")
  const [useCustom, setUseCustom] = useState(false)

  // — Range tab state —
  const [rangeStart, setRangeStart] = useState("")
  const [rangeEnd, setRangeEnd] = useState("")

  const available = questions.length

  // ── Quantity helpers ──
  function handlePreset(n: number) {
    if (n > available) return
    setUseCustom(false)
    setSelectedPreset(n === selectedPreset ? null : n)
    setCustomValue("")
  }

  function handleAll() {
    setUseCustom(false)
    setSelectedPreset(available)
    setCustomValue("")
  }

  function handleCustomChange(e: React.ChangeEvent<HTMLInputElement>) {
    const v = e.target.value.replace(/[^0-9]/g, "")
    setCustomValue(v)
    setUseCustom(true)
    setSelectedPreset(null)
  }

  function getQuantity(): number | null {
    if (useCustom) {
      const n = parseInt(customValue, 10)
      if (!isNaN(n) && n > 0) return Math.min(n, available)
      return null
    }
    if (selectedPreset !== null) return Math.min(selectedPreset, available)
    return null
  }

  // "All" is only true when the dedicated "All" button is active (not a custom
  // value that happens to equal the total, nor a preset that equals it).
  const isAllSelected = !useCustom && selectedPreset === available && available > 0

  // ── Range helpers ──
  function getRangeSlice(): Question[] | null {
    const s = parseInt(rangeStart, 10)
    const e = parseInt(rangeEnd, 10)
    if (isNaN(s) || isNaN(e)) return null
    if (s < 1 || e > available || s > e) return null
    return questions.slice(s - 1, e)
  }

  // ── Start handlers ──
  function handleStart() {
    let result: Question[]
    if (tab === "quantity") {
      const qty = getQuantity()
      if (qty === null) return
      result = isAllSelected ? questions.slice(0, qty) : buildCocktail(questions, qty)
    } else {
      const slice = getRangeSlice()
      if (!slice || slice.length === 0) return
      result = slice
    }

    const trial = mode === "trial" && !review
    onStart(result, trial && (quick || !focusMode), trial && !quick && lockAnswers)
    reset()
  }

  function reset() {
    setSelectedPreset(null)
    setCustomValue("")
    setUseCustom(false)
    setRangeStart("")
    setRangeEnd("")
    setTab("quantity")
    setLockAnswers(false)
  }

  function handleClose() { reset(); onClose() }

  const qty = getQuantity()
  const rangeSlice = getRangeSlice()
  const canStart = tab === "quantity" ? (qty !== null && qty > 0) : (rangeSlice !== null && rangeSlice.length > 0)

  const startLabel = tab === "quantity"
    ? (qty !== null ? `${review ? "Review" : "Begin"} ${qty} Question${qty === 1 ? "" : "s"}` : "Begin Quiz")
    : (rangeSlice ? `Begin Q${rangeStart}–Q${rangeEnd} (${rangeSlice.length})` : "Begin Quiz")

  return (
    <Modal open={open} onClose={handleClose} title={label} widthClass="max-w-md" animated={false}>
      <div className="space-y-4">
        {!quick && <p className="text-sm text-muted-foreground">
          {sublabel && <><span className="font-medium text-foreground">{sublabel}</span><span className="px-1.5">·</span></>}
          {available} questions
        </p>}

        {/* Tab switcher */}
        {!quick && <div className="flex rounded-lg bg-muted p-1">
          <button
            type="button"
            onClick={() => setTab("quantity")}
            className={`flex-1 flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-all ${
              tab === "quantity" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <ShuffleIcon size={12} />
            By Quantity
          </button>
          <button
            type="button"
            onClick={() => setTab("range")}
            className={`flex-1 flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-all ${
              tab === "range" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <HashIcon size={12} />
            By Range
          </button>
        </div>}

        {tab === "quantity" ? (
          <>
            {/* Preset buttons */}
            <div>
              {!quick && <p className="mb-2 text-sm font-medium">How many questions?</p>}
              <div role="group" aria-label="Question count" className="grid grid-cols-3 gap-2">
                {(quick ? QUICK_PRESETS : PRESETS).filter((n) => n <= available).map((n) => {
                  const active = !useCustom && selectedPreset === n
                  return (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handlePreset(n)}
                      className={`rounded-lg border px-3 py-2.5 text-sm font-semibold transition-all
                        ${active
                          ? "border-primary bg-primary text-primary-foreground shadow-sm"
                          : "border-border bg-card text-foreground hover:border-primary/40 hover:bg-muted"
                        }`}
                    >
                      {n}
                    </button>
                  )
                })}
                {!quick && <button
                  type="button"
                  onClick={handleAll}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-semibold transition-all
                    ${isAllSelected
                      ? "border-primary bg-primary text-primary-foreground shadow-sm"
                      : "border-border bg-card text-foreground hover:border-primary/40 hover:bg-muted"
                    }`}
                >
                  All
                </button>}
              </div>
            </div>

            {/* Custom quantity */}
            {!quick && <div>
              <input
                type="number"
                min={1}
                max={available}
                value={customValue}
                onChange={handleCustomChange}
                placeholder={`Or enter 1–${available}`}
                aria-label="Custom question quantity"
                className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>}
          </>
        ) : (
          <>
            {/* Range mode */}
            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Question Number Range
              </p>
              <p className="mb-3 text-xs text-muted-foreground">
                Select questions by their position in this set (1 – {available}). Questions are answered in order, not shuffled.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Start #</label>
                  <input
                    type="number"
                    min={1}
                    max={available}
                    value={rangeStart}
                    onChange={(e) => setRangeStart(e.target.value.replace(/[^0-9]/g, ""))}
                    placeholder="e.g. 1"
                    className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-muted-foreground">End #</label>
                  <input
                    type="number"
                    min={1}
                    max={available}
                    value={rangeEnd}
                    onChange={(e) => setRangeEnd(e.target.value.replace(/[^0-9]/g, ""))}
                    placeholder={`e.g. ${available}`}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>
              </div>

              {/* Range preview */}
              {rangeSlice !== null ? (
                <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3 py-2.5 dark:border-emerald-800/40 dark:bg-emerald-900/20">
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    ✓ {rangeSlice.length} question{rangeSlice.length !== 1 ? "s" : ""} selected (Q{rangeStart}–Q{rangeEnd})
                  </span>
                </div>
              ) : rangeStart && rangeEnd ? (
                <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-200/80 bg-rose-50/60 px-3 py-2.5 dark:border-rose-800/40 dark:bg-rose-900/20">
                  <span className="text-xs font-semibold text-rose-700 dark:text-rose-400">
                    Invalid range. Start must be ≤ End, both within 1–{available}.
                  </span>
                </div>
              ) : null}
            </div>

          </>
        )}

        {mode === "trial" && !review && !quick && (
          <button type="button" role="switch" aria-checked={focusMode} onClick={() => {
            setFocusMode(!focusMode)
            try { localStorage.setItem(FOCUS_KEY, String(!focusMode)) } catch {}
          }} className="flex w-full items-center justify-between gap-3 border-t border-border pt-4 text-left">
            <span>
              <span className="block text-sm font-semibold">Focus mode</span>
              <span className="text-xs text-muted-foreground">Hide game effects during Trial.</span>
            </span>
            <span aria-hidden className={`relative h-6 w-11 shrink-0 rounded-full ${focusMode ? "bg-primary" : "bg-muted"}`}>
              <span className={`absolute top-1 size-4 rounded-full bg-white shadow-sm ${focusMode ? "left-6" : "left-1"}`} />
            </span>
          </button>
        )}

        {mode === "trial" && !review && !quick && (
          <button
            type="button"
            role="switch"
            aria-checked={lockAnswers}
            aria-describedby="answer-lock-hint"
            onClick={() => setLockAnswers(value => !value)}
            className="flex w-full items-center justify-between gap-3 border-t border-border pt-4 text-left"
          >
            <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${lockAnswers ? "bg-primary" : "bg-muted"}`}>
              <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${lockAnswers ? "translate-x-6" : "translate-x-1"}`} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">Confirm each answer</span>
              <span id="answer-lock-hint" className="mt-1 block text-xs text-muted-foreground">Turn on to lock answers before feedback.</span>
            </span>
          </button>
        )}

        {/* CTA */}
        <button
          type="button"
          disabled={!canStart}
          onClick={handleStart}
          className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground shadow-sm transition-all hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>{quick ? "Start" : startLabel}</span>
          <ArrowRightIcon size={15} />
        </button>
      </div>
    </Modal>
  )
}

