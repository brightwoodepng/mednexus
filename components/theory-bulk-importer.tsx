"use client"

import { AcademicLevelSelect } from "@/components/admin/content-academic-levels"
import { useMemo, useRef, useState, type DragEvent } from "react"
import { AlertTriangle, CheckCircle2, ClipboardCopy, FileJson, FileText, FileUp, ImageIcon, Loader2, Trash2, Upload } from "lucide-react"
import { importAuthHeaders, importError } from "@/lib/import-client"
import type { TheoryCollectionKind, TheoryImportImage, TheoryImportItem, TheoryImportValidation } from "@/lib/theory-import"
import { TheoryQuestionMedia } from "@/components/theory-question-media"
import { TheoryMarkdown } from "@/components/theory-markdown"
import { plainTextImportFileType, readPlainTextImportFile } from "@/lib/plain-text-import"

const card = "rounded-2xl border border-border bg-card p-5 shadow-sm"
const button = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition"

function supportedTheoryImportFile(fileName: string) {
  const name = fileName.trim().toLowerCase()
  return name.endsWith(".json") || name.endsWith(".pdf") || name.endsWith(".docx") || plainTextImportFileType(name) !== null
}

async function jsonRequest<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { ...importAuthHeaders(true), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(await importError(response))
  return response.json() as Promise<T>
}

export function TheoryBulkImporter({ collectionKind, defaultSetSize = 20, onImported, onReviewImported }: {
  collectionKind: TheoryCollectionKind
  defaultSetSize?: number
  onImported: () => Promise<void> | void
  onReviewImported: (destination: { groupName: string | null }) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [items, setItems] = useState<TheoryImportItem[]>([])
  const [errors, setErrors] = useState<TheoryImportValidation["errors"]>([])
  const [classLevel, setClassLevel] = useState("")
  const [stage, setStage] = useState<"select" | "extracting" | "parsing" | "preview" | "committing" | "done">("select")
  const [message, setMessage] = useState("")
  const [failure, setFailure] = useState("")
  const [promptCopied, setPromptCopied] = useState(false)
  const kindLabel = collectionKind === "end_of_module" ? "End of Module" : "End of Year"
  const formatRules = collectionKind === "end_of_module"
    ? [
        "Start each section with MODULE: … (required).",
        "Add DISCIPLINE: … only when it helps organise questions inside that module.",
        "Use a separate QUESTION number and QUESTION TITLE for every question.",
        "Keep preambles, A/B/C sub-questions, answers, and images under the correct question.",
      ]
    : [
        "Put DISCIPLINE: … once at the top; the whole document must belong to that one discipline.",
        "Do not add MODULE headings to an End-of-Year document.",
        "Use a separate QUESTION number and QUESTION TITLE for every question.",
        "Keep preambles, A/B/C sub-questions, answers, and images under the correct question.",
      ]
  const formattingPrompt = collectionKind === "end_of_module"
    ? `Organize and reformat all raw Theory questions in the attached slide or document to follow the exact MedNexus End-of-Module structure shown below. Number the question blocks continuously as QUESTION 1, QUESTION 2, QUESTION 3, and so on. Generate a concise, specific QUESTION TITLE from the main subject, clinical problem, or learning focus of each question. Preserve the exact MODULE and DISCIPLINE headings already present. If a discipline is missing, infer a concise, standard medical discipline from the question content. Preserve every question, sub-question, heading, and embedded image in its original order. Keep a shared scenario or exhibit description as a separate preamble. Put every sub-question on its own A/B/C or numbered line, and organize MODEL ANSWER with matching labeled headings in the same order. Never flatten separate questions or answer paragraphs into one paragraph. If the source has no answers or marking points, do not solve the questions and do not invent answers or marking schemes. Apart from generating titles and missing disciplines, do not add, remove, rewrite, or summarize any question. Return a clean .docx, .txt, or .md file ready for MedNexus import.

EXAMPLE TO FOLLOW

MODULE: Cardiovascular Medicine

DISCIPLINE: Cardiology

QUESTION 1

QUESTION TITLE: Acute pulmonary oedema assessment

QUESTION:
A 68-year-old man presents with severe breathlessness, orthopnoea and pink frothy sputum. Discuss your assessment, investigations and immediate management of this patient.

QUESTION 2

QUESTION TITLE: Complications of myocardial infarction

QUESTION:
Outline the early and late complications of acute myocardial infarction and briefly describe how they may be recognized clinically.

DISCIPLINE: Cardiovascular Pharmacology

QUESTION 3

QUESTION TITLE: Angiotensin-converting enzyme inhibitors

QUESTION:
Discuss the mechanism of action, therapeutic uses and important adverse effects of angiotensin-converting enzyme inhibitors.

Continue the same numbered structure for every remaining question. Only include MODEL ANSWER and KEY POINTS under a question when they already exist in the source document.`
    : `Organize and reformat all raw Theory questions in the attached slide or document to follow the exact MedNexus End-of-Year structure shown below. One End-of-Year document contains questions from one discipline only. Put one DISCIPLINE heading at the top and apply that same discipline to every question in the document. Never add another discipline, MODULE, rotation, or course heading. Number the question blocks continuously as QUESTION 1, QUESTION 2, QUESTION 3, and so on. Generate a concise, specific QUESTION TITLE from the main subject, clinical problem, or learning focus of each question. Preserve the existing discipline name exactly. If it is missing, infer one concise, standard medical discipline from the entire document and use it once at the top. Preserve every question, sub-question, heading, and embedded image in its original order. Keep a shared scenario or exhibit description as a separate preamble. Put every sub-question on its own A/B/C or numbered line, and organize MODEL ANSWER with matching labeled headings in the same order. Never flatten separate questions or answer paragraphs into one paragraph. If the source has no answers or marking points, do not solve the questions and do not invent answers or marking schemes. Apart from generating titles and the single missing discipline, do not add, remove, rewrite, or summarize any question. Return a clean .docx, .txt, or .md file ready for MedNexus import.

EXAMPLE TO FOLLOW

DISCIPLINE: Pathology

QUESTION 1

QUESTION TITLE: Acute inflammation assessment

PREAMBLE:
A tissue specimen from an infected wound shows an acute inflammatory response. [IMAGE_1]

QUESTION:
A. Describe the vascular events in acute inflammation.
B. Explain the main cellular events.
C. State two possible outcomes.

MODEL ANSWER:
A. Vascular events
- Brief vasoconstriction followed by vasodilatation.
- Increased vascular permeability with protein-rich exudate.

B. Cellular events
- Margination, rolling, adhesion and transmigration of leukocytes.
- Chemotaxis and phagocytosis at the site of injury.

C. Outcomes
- Complete resolution.
- Abscess formation, fibrosis or progression to chronic inflammation.

KEY POINTS:
- Correct sequence of vascular events
- Correct sequence of leukocyte recruitment
- Two valid outcomes

IMAGES:
[IMAGE_1]

QUESTION 2

QUESTION TITLE: Coagulative necrosis

QUESTION:
Describe the causes, morphology and clinical significance of coagulative necrosis.

QUESTION 3

QUESTION TITLE: Neoplasia and metastasis

QUESTION:
Explain the biological steps involved in invasion and haematogenous metastasis of a malignant tumour.

Continue the same numbered structure for every remaining question under the single Pathology discipline. PREAMBLE, MODEL ANSWER, KEY POINTS, and IMAGES are optional: include them only when they already exist in the source document. Keep every A/B/C item on its own line and use matching A/B/C headings in MODEL ANSWER.`

  const groups = useMemo(() => {
    const map = new Map<string, { label: string; count: number; images: number }>()
    for (const item of items) {
      const label = [item.collectionTitle, item.moduleName, item.disciplineName].filter(Boolean).join(" / ")
      const current = map.get(label) ?? { label, count: 0, images: 0 }
      current.count++
      current.images += item.media.length
      map.set(label, current)
    }
    return [...map.values()]
  }, [items])

  const selectFile = (selected: File | null) => {
    setFailure("")
    if (selected && !supportedTheoryImportFile(selected.name)) {
      setFile(null)
      setFailure("Unsupported file type. Choose a .pdf, .docx, .json, .txt, or .md file.")
      return
    }
    setFile(selected)
  }

  const handleDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault()
    if (!classLevel || stage !== "select") return
    selectFile(event.dataTransfer.files?.[0] ?? null)
  }

  const processFile = async () => {
    if (!file || !classLevel) return
    setFailure("")
    setErrors([])
    setItems([])
    try {
      if (file.name.toLowerCase().endsWith(".json")) {
        setStage("parsing")
        setMessage("Validating Theory hierarchy and questions…")
        const payload = JSON.parse(await file.text()) as unknown
        const result = await jsonRequest<TheoryImportValidation>("/api/admin/theory/import", { action: "validate", collectionKind, payload })
        setItems(result.items)
        setErrors(result.errors)
      } else if (plainTextImportFileType(file.name)) {
        setStage("parsing")
        setMessage("Reading text and building Theory questions…")
        const text = await readPlainTextImportFile(file)
        const result = await jsonRequest<TheoryImportValidation>("/api/admin/theory/import", {
          action: "parse",
          collectionKind,
          text,
          images: [],
        })
        setItems(result.items)
        setErrors(result.errors)
      } else {
        setStage("extracting")
        setMessage("Extracting document text and embedded images…")
        const form = new FormData()
        form.append("file", file)
        const endpoint = file.name.toLowerCase().endsWith(".pdf") ? "/api/parse-pdf-file" : "/api/parse-docx"
        const extractedResponse = await fetch(endpoint, { method: "POST", body: form, headers: importAuthHeaders() })
        if (!extractedResponse.ok) throw new Error(await importError(extractedResponse))
        const extracted = await extractedResponse.json() as { text: string; images?: TheoryImportImage[] }
        setStage("parsing")
        setMessage(`Building modules, disciplines, and questions${extracted.images?.length ? ` from ${extracted.images.length} embedded images` : ""}…`)
        const result = await jsonRequest<TheoryImportValidation>("/api/admin/theory/import", {
          action: "parse",
          collectionKind,
          text: extracted.text,
          images: extracted.images ?? [],
        })
        setItems(result.items)
        setErrors(result.errors)
      }
      setStage("preview")
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Unable to parse this Theory file.")
      setStage("select")
    }
  }

  const commit = async () => {
    if (!items.length || !classLevel) return
    setFailure("")
    setStage("committing")
    setMessage("Creating hierarchy and saving imported questions as drafts…")
    try {
      const staged = await jsonRequest<{ id: string }>("/api/admin/content/imports", {
        bank: "theory", sourceName: file?.name || "Theory bulk importer", drafts: items, errors,
      })
      const result = await jsonRequest<{
        summary: { created: number; updated: number; skipped: number; modules: number; disciplines: number; unassigned: number }
      }>("/api/admin/theory/import", { action: "commit", collectionKind, items, classLevel })
      await fetch(`/api/admin/content/imports/${staged.id}`, {
        method: "PATCH",
        headers: { ...importAuthHeaders(true), "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_committed" }),
      })
      setMessage(`${result.summary.created} draft questions imported; ${result.summary.updated} existing questions received answers; ${result.summary.skipped} unchanged duplicates skipped.`)
      setStage("done")
      await onImported()
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Unable to commit this Theory import.")
      setStage("preview")
    }
  }

  const reset = () => {
    setFile(null)
    setItems([])
    setErrors([])
    setFailure("")
    setMessage("")
    setStage("select")
    if (inputRef.current) inputRef.current.value = ""
  }

  if (stage === "done") {
    const groupName = collectionKind === "end_of_module" ? items[0]?.moduleName : items[0]?.disciplineName
    return <section className={`${card} max-w-3xl py-12 text-center`}><CheckCircle2 className="mx-auto text-emerald-600" size={38}/><h2 className="mt-4 text-2xl font-bold">{kindLabel} import complete</h2><p className="mt-2 text-sm text-muted-foreground">{message}</p><p className="mt-2 text-sm text-muted-foreground">Imported questions are saved as Draft and will not appear in the learner Theory Vault until you publish them. Review them in their assigned folder and numbered set.</p><div className="mt-5 flex flex-wrap justify-center gap-3"><button onClick={() => onReviewImported({ groupName: groupName || null })} className={`${button} bg-primary text-primary-foreground`}><CheckCircle2 size={16}/>Review imported questions</button><button onClick={reset} className={`${button} border border-border`}><Upload size={16}/>Import another file</button></div></section>
  }

  return <div className="space-y-5">
    <section className={card}>
      <div className="flex items-start gap-4"><span className="rounded-2xl bg-primary/10 p-3 text-primary"><FileUp size={24}/></span><div><p className="text-xs font-bold uppercase tracking-[.16em] text-primary">Importing into {kindLabel}</p><h2 className="mt-1 text-xl font-bold">Bulk Theory importer</h2><p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">Import PDF, Word, plain text, Markdown, or structured JSON. {collectionKind === "end_of_module" ? "Module headings are required; a related discipline is optional." : "Discipline headings are required."} Questions keep their source order and are automatically divided into numbered sets of up to {defaultSetSize}.</p></div></div>
      <div className="mt-4 max-w-xs"><AcademicLevelSelect value={classLevel} onChange={setClassLevel} /></div>
      <input disabled={!classLevel} ref={inputRef} type="file" accept=".pdf,.docx,.json,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/json,text/plain,text/markdown" className="sr-only" onChange={event => selectFile(event.target.files?.[0] ?? null)}/>
      <button type="button" disabled={!classLevel} onClick={() => inputRef.current?.click()} onDragOver={event => event.preventDefault()} onDrop={handleDrop} className="mt-5 flex min-h-40 w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-primary/30 bg-primary/5 p-6 text-center transition hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-50">
        <span className="flex gap-2 text-primary"><FileText/><FileJson/><ImageIcon/></span>
        <b className="mt-3">{file ? file.name : "Choose or drop a PDF, Word, text, Markdown, or JSON file"}</b>
        <span className="mt-1 text-xs text-muted-foreground">{file ? `${(file.size / 1024 / 1024).toFixed(2)} MB` : "Maximum file size 25 MB · PNG, JPEG, and WebP images supported"}</span>
      </button>
      {failure && <div role="alert" className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{failure}</div>}
      {(stage === "extracting" || stage === "parsing" || stage === "committing") && <div className="mt-4 flex items-center gap-3 rounded-xl bg-muted px-4 py-3 text-sm"><Loader2 className="animate-spin text-primary" size={18}/>{message}</div>}
      <div className="mt-4 flex justify-end"><button disabled={!file || stage !== "select"} onClick={processFile} className={`${button} bg-primary text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50`}><FileUp size={16}/>Parse and preview</button></div>
    </section>

    <details className={`${card} overflow-hidden p-0`}>
      <summary className="cursor-pointer px-5 py-4 font-bold">{kindLabel} formatting tips</summary>
      <div className="border-t border-border">
        <div className="border-b border-border bg-primary/5 px-5 py-4">
          <p className="text-xs font-bold uppercase tracking-wider text-primary">Required structure</p>
          <ul className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
            {formatRules.map(rule => <li key={rule} className="rounded-lg border border-border bg-background px-3 py-2">{rule}</li>)}
          </ul>
        </div>
        <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center">
          <div>
            <b className="text-sm">AI formatting prompt and {kindLabel} example</b>
            <p className="mt-0.5 text-xs text-muted-foreground">Copy this prompt and send it to the AI together with your document.</p>
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(formattingPrompt).then(() => {
                setPromptCopied(true)
                setTimeout(() => setPromptCopied(false), 2200)
              })
            }}
            className={`${button} min-h-9 border border-border bg-background px-3 text-xs sm:ml-auto`}
          >
            {promptCopied ? <CheckCircle2 size={14}/> : <ClipboardCopy size={14}/>}
            {promptCopied ? "Copied!" : "Copy prompt and example"}
          </button>
        </div>
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap p-5 font-mono text-[11px] leading-relaxed text-foreground/80">{formattingPrompt}</pre>
      </div>
    </details>

    {stage === "preview" && <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3"><div><span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-bold text-amber-700">Not saved yet</span><h2 className="mt-3 text-xl font-bold">Import preview</h2><p className="mt-1 text-sm text-muted-foreground">{items.length} valid questions across {groups.length} hierarchy paths. Review them, then use the save button below to add them to the Theory Vault.</p></div><button onClick={reset} className={`${button} border border-border`}>Start over</button></div>
      <div className="mt-5 grid gap-3 sm:grid-cols-3">{groups.map(group => <div key={group.label} className="rounded-xl border border-border bg-muted/20 p-3"><b className="text-sm">{group.label}</b><p className="mt-1 text-xs text-muted-foreground">{group.count} questions · {Math.ceil(group.count/defaultSetSize)} set allocation{Math.ceil(group.count/defaultSetSize) === 1 ? "" : "s"} · {group.images} images</p></div>)}</div>
      {errors.length > 0 && <div className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4"><div className="flex items-center gap-2 font-bold text-amber-800 dark:text-amber-200"><AlertTriangle size={17}/>{errors.length} rows need attention and will not be imported</div><ul className="mt-2 space-y-1 text-sm text-amber-900 dark:text-amber-100">{errors.slice(0, 10).map(error => <li key={`${error.row}-${error.message}`}>Row {error.row || "—"}: {error.message}</li>)}</ul></div>}
      <div className="mt-5 max-h-[42rem] space-y-3 overflow-y-auto pr-1">{items.map((item, index) => <article key={`${item.prompt}-${index}`} className="rounded-xl border border-border p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0 flex-1"><p className="text-xs font-bold uppercase tracking-wide text-primary">{[item.collectionTitle,item.moduleName,item.disciplineName].filter(Boolean).join(" / ")}</p><h3 className="mt-1 font-bold">{item.title}</h3><TheoryMarkdown children={item.prompt} className="mt-2 text-muted-foreground"/>{item.modelAnswer?<details className="mt-3 rounded-lg border border-border bg-muted/20 p-3"><summary className="cursor-pointer text-xs font-bold">Preview structured model answer</summary><TheoryMarkdown children={item.modelAnswer} className="mt-2"/></details>:null}{item.modelAnswer && item.keyMarkingPoints.length ? <p className="mt-2 text-xs font-semibold text-primary">{item.marks} marks · {item.keyMarkingPoints.length} key points · Automatically allocated draft</p> : <p className="mt-2 text-xs font-semibold text-amber-600 dark:text-amber-400">Prompt only · Publish for practice while the model answer is prepared</p>}</div><button onClick={() => setItems(current => current.filter((_, itemIndex) => itemIndex !== index))} aria-label="Remove from import" className="rounded-lg p-2 text-destructive hover:bg-destructive/10"><Trash2 size={16}/></button></div>{item.media.length > 0 && <div className="mt-3"><TheoryQuestionMedia media={item.media} compact/></div>}</article>)}</div>
      <div className="mt-5 flex justify-end"><button disabled={!items.length || !classLevel} onClick={commit} className={`${button} bg-primary text-primary-foreground disabled:opacity-50`}><CheckCircle2 size={16}/>Save {items.length} drafts to Theory Vault</button></div>
    </section>}
  </div>
}
