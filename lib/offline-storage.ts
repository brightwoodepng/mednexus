import type { Question } from "@/lib/types"

const DB_NAME = "mednexus-offline"
const DB_VERSION = 2
const PACKS = "content-packs"
const THEORY = "theory-cache"
const OUTBOX = "sync-outbox"

export type OfflinePack = {
  id: string
  kind: "mcq-module" | "theory-set"
  ownerId: string
  title: string
  questions: Question[]
  itemCount: number
  downloadedAt: string
  updatedAt: string | null
  moduleVersion?: string
  bytes: number
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("Offline storage is unavailable in this browser."))
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(PACKS)) db.createObjectStore(PACKS, { keyPath: "id" })
      if (!db.objectStoreNames.contains(THEORY)) db.createObjectStore(THEORY, { keyPath: "id" })
      if (!db.objectStoreNames.contains(OUTBOX)) db.createObjectStore(OUTBOX, { keyPath: "id" })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error("Unable to open offline storage."))
  })
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error("Offline storage request failed."))
  })
}

async function cacheMediaAssets(records: unknown[]) {
  if (typeof caches === "undefined") return
  const urls = new Set<string>()
  for (const record of records) {
    const media = (record as { media?: Array<{ url?: string }> })?.media
    for (const item of media ?? []) if (item.url) urls.add(item.url)
  }
  if (!urls.size) return
  const cache = await caches.open("mednexus-offline-media-v1")
  for (const url of urls) {
    try {
      const response = await fetch(url)
      if (response.ok) await cache.put(url, response)
    } catch { /* The content remains downloadable even if one optional image fails. */ }
  }
}

export function academicOfflineOwner(uid: string, classLevel?: string) {
  if (process.env.NEXT_PUBLIC_MEDNEXUS_ACADEMIC_ACCESS !== "true") return uid
  return JSON.stringify([uid, classLevel ?? ""])
}

export function mcqPackId(ownerId: string, module: string) {
  return `mcq:${ownerId}:${module}`
}

export async function saveMcqPack(ownerId: string, module: string, questions: Question[], updatedAt: string | null, moduleVersion?: string) {
  const db = await openOfflineDb()
  const serialised = JSON.stringify(questions)
  const pack: OfflinePack = {
    id: mcqPackId(ownerId, module), kind: "mcq-module", ownerId, title: module, questions,
    downloadedAt: new Date().toISOString(), updatedAt, moduleVersion, bytes: new Blob([serialised]).size, itemCount: questions.length,
  }
  await requestResult(db.transaction(PACKS, "readwrite").objectStore(PACKS).put(pack))
  db.close()
  await cacheMediaAssets(questions)
  return pack
}

export async function loadMcqPack(ownerId: string, module: string): Promise<OfflinePack | null> {
  const db = await openOfflineDb()
  const result = await requestResult(db.transaction(PACKS).objectStore(PACKS).get(mcqPackId(ownerId, module))) as OfflinePack | undefined
  db.close()
  return result ?? null
}

export async function listOfflinePacks(ownerId: string): Promise<OfflinePack[]> {
  const db = await openOfflineDb()
  const all = await requestResult(db.transaction(PACKS).objectStore(PACKS).getAll()) as OfflinePack[]
  db.close()
  return all.filter(pack => pack.ownerId === ownerId).sort((a, b) => b.downloadedAt.localeCompare(a.downloadedAt))
}

export async function deleteOfflinePack(id: string) {
  const db = await openOfflineDb()
  await requestResult(db.transaction(PACKS, "readwrite").objectStore(PACKS).delete(id))
  db.close()
}

/** Keep one resumable Trial question set per account and academic level. */
export async function saveTrialQuestionSnapshot(ownerId: string, startedAt: number, questions: Question[]) {
  const db = await openOfflineDb()
  try {
    await requestResult(db.transaction(THEORY, "readwrite").objectStore(THEORY).put({
      id: `trial-attempt:${ownerId}`, startedAt, questions,
    }))
  } finally { db.close() }
}

export async function loadTrialQuestionSnapshot(ownerId: string, startedAt: number): Promise<Question[] | null> {
  const db = await openOfflineDb()
  try {
    const snapshot = await requestResult(db.transaction(THEORY).objectStore(THEORY).get(`trial-attempt:${ownerId}`))
    return snapshot?.startedAt === startedAt && Array.isArray(snapshot.questions) ? snapshot.questions : null
  } finally { db.close() }
}

export async function downloadTheorySet(ownerId: string, setId: string, title?: string) {
  const setUrl = `/api/theory?mode=set&id=${encodeURIComponent(setId)}`
  const set = await offlineTheoryFetch<{ setLabel?: string; name?: string; questions?: Array<{ id: string }> }>(setUrl)
  const details: unknown[] = []
  const ids = set.questions?.map(question => question.id) ?? []
  for (let offset = 0; offset < ids.length; offset += 4) {
    const batch = await Promise.all(ids.slice(offset, offset + 4).map(id => offlineTheoryFetch(`/api/theory?mode=question&id=${encodeURIComponent(id)}`)))
    details.push(...batch)
  }
  await cacheMediaAssets(details)
  const db = await openOfflineDb()
  const pack: OfflinePack = {
    id: `theory:${ownerId}:${setId}`, kind: "theory-set", ownerId,
    title: title ?? set.setLabel ?? set.name ?? "Theory set", questions: [], itemCount: ids.length,
    downloadedAt: new Date().toISOString(), updatedAt: null,
    bytes: new Blob([JSON.stringify({ set, details })]).size,
  }
  await requestResult(db.transaction(PACKS, "readwrite").objectStore(PACKS).put(pack))
  db.close()
  return pack
}

function currentOwnerId() {
  if (typeof localStorage === "undefined") return "anonymous"
  return academicOfflineOwner(localStorage.getItem("mednexus-uid") ?? "anonymous",
    localStorage.getItem("mednexus-class-level") ?? undefined)
}

export async function cacheTheoryResponse(url: string, payload: unknown, ownerId = currentOwnerId()) {
  const db = await openOfflineDb()
  await requestResult(db.transaction(THEORY, "readwrite").objectStore(THEORY).put({ id: `${ownerId}:${url}`, ownerId, url, payload, cachedAt: new Date().toISOString() }))
  db.close()
}

export async function loadTheoryResponse<T>(url: string, ownerId = currentOwnerId()): Promise<T | null> {
  const db = await openOfflineDb()
  const result = await requestResult(db.transaction(THEORY).objectStore(THEORY).get(`${ownerId}:${url}`)) as { payload: T } | undefined
  db.close()
  return result?.payload ?? null
}

export async function queueTheoryMutation(url: string, init: RequestInit) {
  const db = await openOfflineDb()
  const ownerId = typeof localStorage === "undefined" ? "anonymous" : localStorage.getItem("mednexus-uid") ?? "anonymous"
  const item = { id: crypto.randomUUID(), ownerId, url, method: init.method ?? "POST", headers: init.headers ?? {}, body: init.body ?? null, createdAt: new Date().toISOString() }
  await requestResult(db.transaction(OUTBOX, "readwrite").objectStore(OUTBOX).put(item))
  db.close()
}

export async function flushOfflineOutbox() {
  if (typeof navigator !== "undefined" && !navigator.onLine) return 0
  const db = await openOfflineDb()
  const all = await requestResult(db.transaction(OUTBOX).objectStore(OUTBOX).getAll()) as Array<{ id: string; ownerId: string; url: string; method: string; headers: HeadersInit; body: BodyInit | null }>
  let sent = 0
  const ownerId = typeof localStorage === "undefined" ? "anonymous" : localStorage.getItem("mednexus-uid") ?? "anonymous"
  for (const item of all.filter(entry => entry.ownerId === ownerId)) {
    try {
      const response = await fetch(item.url, { method: item.method, headers: item.headers, body: item.body })
      if (response.ok) {
        await requestResult(db.transaction(OUTBOX, "readwrite").objectStore(OUTBOX).delete(item.id))
        sent += 1
      }
    } catch { break }
  }
  db.close()
  return sent
}

export async function offlineTheoryFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const method = init?.method?.toUpperCase() ?? "GET"
  if (method === "GET") {
    const owner = currentOwnerId()
    let response: Response
    try {
      response = await fetch(url, { cache: "no-store", ...init })
    } catch (error) {
      if (init?.signal?.aborted) throw error
      const cached = await loadTheoryResponse<T>(url, owner).catch(() => null)
      if (cached !== null && currentOwnerId() === owner) return cached
      throw error
    }
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data.error ?? "Something went wrong.")
    if (currentOwnerId() !== owner) throw new Error("Your study session changed. Open the page again.")
    await cacheTheoryResponse(url, data, owner).catch(() => {})
    return data as T
  }
  try {
    const response = await fetch(url, init)
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data.error ?? "Something went wrong.")
    return data as T
  } catch (error) {
    await queueTheoryMutation(url, init ?? { method })
    return { queued: true, offline: true } as T
  }
}
