"use client"

import { useEffect, useState } from "react"
import { ALL_LEVELS } from "@/lib/levels"

type Group = { kind: "mcq_module" | "theory_module" | "theory_year_discipline"; id: string; name: string; levels: string[] }

const groupLabels = {
  mcq_module: "MCQ modules",
  theory_module: "Theory · End of Module",
  theory_year_discipline: "Theory · End of Year",
} as const

export function AcademicLevelSelect({ value, onChange }: { value: string; onChange: (level: string) => void }) {
  return <label className="flex flex-col gap-2 text-sm font-semibold">
    Academic level
    <select className="rounded-lg border border-border bg-background px-3 py-2" value={value} onChange={event => onChange(event.target.value)} required>
      <option value="">Choose a level</option>
      {ALL_LEVELS.map(level => <option key={level} value={level}>{level}</option>)}
    </select>
  </label>
}

export function ContentAcademicLevels({ moduleName, onLevelsSaved }: { moduleName?: string; onLevelsSaved?: () => void } = {}) {
  const [groups, setGroups] = useState<Group[]>([])
  const [status, setStatus] = useState("Loading content groups…")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      try {
        const response = await fetch("/api/admin/content/academic-levels", { signal: controller.signal })
        const data = await response.json() as { groups?: Group[]; error?: string }
        if (!response.ok || !data.groups) throw new Error(data.error ?? "Content groups could not be loaded.")
        const groups = moduleName === undefined ? data.groups : data.groups.filter(group => group.kind === "mcq_module" && group.id === moduleName)
        setGroups(groups)
        setStatus(groups.length ? "" : "No groups available.")
      } catch (error) {
        if (!controller.signal.aborted) setStatus(error instanceof Error ? error.message : "Content groups could not be loaded.")
      }
    })()
    return () => controller.abort()
  }, [moduleName])

  async function save(group: Group) {
    setSaving(true)
    try {
      const result = await fetch("/api/admin/content/academic-levels", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: group.kind, id: group.id, levels: group.levels }),
      })
      const data = await result.json().catch(() => ({}))
      if (result.ok) onLevelsSaved?.()
      setStatus(result.ok ? `Saved levels for ${group.name}.` : data.error ?? "Could not save the academic levels.")
    } catch {
      setStatus("Could not save the academic levels.")
    } finally {
      setSaving(false)
    }
  }

  return <div className="space-y-4">
    {status && <p role="status" className="text-sm">{status}</p>}
    {Object.entries(groupLabels).map(([kind, label]) => {
      const matches = groups.filter(group => group.kind === kind)
      return matches.length > 0 && <section key={kind} className="rounded-xl border border-border bg-card p-4">
        <h2 className="font-bold">{label}</h2>
        {matches.map(group => <fieldset key={group.id} disabled={saving} className="mt-4 rounded-lg border border-border p-3">
          <legend className="px-1 text-sm font-semibold">{group.name}</legend>
          <div className="flex flex-wrap gap-3">{ALL_LEVELS.map(level => <label key={level} className="flex items-center gap-1.5 text-sm">
            <input type="checkbox" checked={group.levels.includes(level)} onChange={event => {
              const checked = event.target.checked
              setGroups(current => current.map(item => item.id === group.id && item.kind === group.kind
                ? { ...item, levels: checked ? [...item.levels, level] : item.levels.filter(value => value !== level) }
                : item))
            }} />{level}
          </label>)}</div>
          <button type="button" disabled={!group.levels.length || saving} onClick={() => void save(group)} className="mt-3 rounded-lg border border-border px-3 py-2 text-sm font-semibold disabled:opacity-50">Save levels</button>
        </fieldset>)}
      </section>
    })}
  </div>
}
