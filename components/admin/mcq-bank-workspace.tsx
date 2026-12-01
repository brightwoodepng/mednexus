"use client"

import { useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import { LayoutGrid, ListTree } from "lucide-react"
import { UniversalImporter } from "@/components/universal-importer"
import { McqModernWorkspace } from "@/components/admin/mcq-modern-workspace"
import { LegacyMcqWorkspace } from "@/components/admin/legacy-mcq-workspace"
import { AcademicLevelSelect } from "@/components/admin/content-academic-levels"
import type { Question } from "@/lib/types"

type ManagerView = "modern" | "legacy"
const preferenceKey = "mednexus.admin.mcq-manager-view"

export function McqBankWorkspace() {
  const [importerOpen, setImporterOpen] = useState(false)
  const [classLevel, setClassLevel] = useState("")
  const [importError, setImportError] = useState("")
  const [pendingImport, setPendingImport] = useState<Question[] | null>(null)
  const [view, setView] = useState<ManagerView>("modern")
  const [ready, setReady] = useState(false)
  const searchParams = useSearchParams()

  useEffect(() => {
    const saved = window.localStorage.getItem(preferenceKey)
    if (saved === "legacy" || saved === "modern") setView(saved)
    setReady(true)
  }, [])
  useEffect(() => { if (searchParams.get("import") === "true") { setView("legacy"); setImporterOpen(true) } }, [searchParams])

  function choose(next: ManagerView) {
    setView(next)
    window.localStorage.setItem(preferenceKey, next)
  }

  async function importQuestions(questions: Question[]) {
    try {
      const response = await fetch("/api/admin/content/imports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bank: "mcq", sourceName: "MCQ universal importer", classLevel, drafts: questions }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error ?? "Unable to save MCQ drafts.")
      setPendingImport(questions)
      setImporterOpen(false)
      setClassLevel("")
      setImportError("")
      choose("legacy")
    } catch (error) {
      setImporterOpen(false)
      setClassLevel("")
      setImportError(error instanceof Error ? error.message : "Unable to save MCQ drafts.")
    }
  }

  return <>
    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">MCQ Bank</h1>
      <div className="grid grid-cols-2 rounded-xl border border-border bg-muted/60 p-1" aria-label="MCQ manager view">
        <button onClick={() => choose("modern")} aria-pressed={view === "modern"} className={"inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors " + (view === "modern" ? "bg-background text-primary shadow-sm" : "text-muted-foreground hover:text-foreground")}><LayoutGrid size={16}/>Manager</button>
        <button onClick={() => choose("legacy")} aria-pressed={view === "legacy"} title="Compatibility editor" className={"inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors " + (view === "legacy" ? "bg-background text-primary shadow-sm" : "text-muted-foreground hover:text-foreground")}><ListTree size={16}/>Legacy</button>
      </div>
    </div>
    {!ready ? <div className="min-h-64 animate-pulse rounded-2xl bg-muted"/> : view === "modern" ? <McqModernWorkspace onOpenImporter={() => setImporterOpen(true)}/> : <LegacyMcqWorkspace pendingImport={pendingImport} onPendingImportConsumed={() => setPendingImport(null)} onOpenImporter={() => setImporterOpen(true)}/>}
    {importError && <p role="alert" className="mt-3 text-sm text-destructive">{importError}</p>}
    {importerOpen && !classLevel && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-4">
      <div role="dialog" aria-label="Choose the MCQ academic level" className="w-full max-w-sm space-y-4 rounded-xl bg-background p-5">
        <AcademicLevelSelect value={classLevel} onChange={setClassLevel} />
        <button type="button" className="rounded-lg border px-3 py-2" onClick={() => setImporterOpen(false)}>Cancel</button>
      </div>
    </div>}
    {importerOpen && classLevel && (
      <UniversalImporter onImport={questions => void importQuestions(questions)} onClose={() => { setImporterOpen(false); setClassLevel("") }}/>
    )}
  </>
}
