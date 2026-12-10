"use client"

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
  type ReactNode,
} from "react"
import type { HistoryEntry, UserProgress, ExamScore } from "@/lib/types"
import { updateSrsFromHistory } from "@/lib/srs"
import type { ReviewSession } from "@/lib/review-session"
import type { QuizSession } from "@/lib/quiz-session"
import { countTrialAnswers, applyPendingMutations, type SyncMutation } from "@/lib/progress-sync"
import { rememberIndexNumber } from "@/lib/auth-preferences"

export type UserRole = "guest" | "user"

export interface AppUser {
  uid: string
  name: string
  role: UserRole
  /** Display hint from a server-verified login; never used for authorization. */
  serverRole?: "STUDENT" | "ADMIN" | "SUPER_ADMIN"
  canAccessAdmin?: boolean
  /** True only after `/api/auth/session` has verified the current cookie. */
  sessionVerified?: boolean
  status?: string
  indexNumber?: string
  level?: string
  classLevel?: string
}

interface AppContextValue {
  user: AppUser | null
  authReady: boolean
  cloudEnabled: boolean
  saveReviewSession: (session: ReviewSession | null) => void
  saveActiveQuizSession: (session: QuizSession | null) => void
  flushProgress: () => Promise<boolean>
  requiresPasswordUpdate: boolean
  progress: UserProgress
  enterApp: (name: string, classLevel: string) => Promise<void>
  loginUser: (indexNumber: string, password: string) => Promise<{ ok: boolean; error?: string }>
  registerUser: (name: string, level: string, indexNumber: string, password: string) => Promise<{ ok: boolean; error?: string; status?: string }>
  updatePassword: (newPassword: string) => Promise<{ ok: boolean; error?: string }>
  signOutUser: () => void
  updateName: (name: string) => Promise<void>
  toggleFlag: (questionId: string) => void
  recordHistory: (entries: HistoryEntry[], checkpoint?: QuizSession) => void
  clearWeakAreas: (mode: "trial" | "exam") => void
  saveExamScore: (score: ExamScore) => void
  markNotificationsRead: () => void
  toggleMuteNotificationType: (type: string) => void
  toggleFavoriteModule: (module: string) => void
}

const AppContext = createContext<AppContextValue | undefined>(undefined)

const EMPTY_PROGRESS: UserProgress = {
  totalAnswered: 0,
  totalCorrect: 0,
  flaggedQuestionIds: [],
  streak: 0,
  lastStudyDate: null,
  history: [],
  examScores: [],
  notificationsLastRead: 0,
  mutedNotificationTypes: [],
  favoriteModules: [],
  srsData: {},
}

const LS_UID = "mednexus-uid"
const LS_NAME = "mednexus-name"
const LS_ROLE = "mednexus-role"
const LS_STATUS = "mednexus-status"
const LS_PROGRESS = "mednexus-progress"
const LS_REQUIRES_PW_UPDATE = "mednexus-requires-pw-update"
const LS_CLASS_LEVEL = "mednexus-class-level"
const LS_GUEST_TOKEN = "mednexus-guest-token"
const LS_USER_TOKEN = "mednexus-user-token"

function todayStr() {
  return new Date().toISOString().slice(0, 10)
}

function nextStreak(progress: UserProgress): number {
  const today = todayStr()
  if (progress.lastStudyDate === today) return progress.streak || 1
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
  if (progress.lastStudyDate === yesterday) return (progress.streak || 0) + 1
  return 1
}

// Store the verified version with the snapshot in one write. Optimistic local
// edits omit it so a reload can reconcile against the server.
function saveLocal(uid: string, progress: UserProgress, snapshotVersion?: number) {
  try {
    localStorage.setItem(LS_PROGRESS + "-" + uid, JSON.stringify({ ...progress, _cachedSnapshotVersion: snapshotVersion }))
  } catch {}
}

function loadLocalSnapshot(uid: string): { progress: UserProgress; version?: number } {
  try {
    const raw = localStorage.getItem(LS_PROGRESS + "-" + uid)
    if (raw) {
      const { _cachedSnapshotVersion, ...progress } = JSON.parse(raw)
      return {
        progress: { ...EMPTY_PROGRESS, ...progress },
        version: Number.isSafeInteger(_cachedSnapshotVersion) && _cachedSnapshotVersion >= 0 ? _cachedSnapshotVersion : undefined,
      }
    }
  } catch {}
  return { progress: EMPTY_PROGRESS }
}

function loadLocal(uid: string): UserProgress {
  return loadLocalSnapshot(uid).progress
}

function clearLocalLearnerState(uid: string) {
  try {
    localStorage.removeItem(LS_UID)
    localStorage.removeItem(LS_NAME)
    localStorage.removeItem(LS_ROLE)
    localStorage.removeItem(LS_STATUS)
    localStorage.removeItem(LS_REQUIRES_PW_UPDATE)
    localStorage.removeItem(LS_CLASS_LEVEL)
    localStorage.removeItem(LS_USER_TOKEN)
    localStorage.removeItem(LS_PROGRESS + "-" + uid)
  } catch {}
}

type AuthHeader = { key: string; value: string } | null

type SessionAccount = {
  uid: string
  name: string
  status: string
  classLevel: string
  role: NonNullable<AppUser["serverRole"]>
  canAccessAdmin: boolean
}

type GuestSessionAccount = { uid: string; name: string; classLevel: string; expiresAt: string }

function guestTokenExpiry(token: string | null): number | null {
  if (!token) return null
  try {
    const encoded = token.slice(0, token.lastIndexOf("."))
    const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/")
    const normalized = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")
    const payload = JSON.parse(atob(normalized)) as { exp?: unknown }
    return typeof payload.exp === "number" ? payload.exp * 1000 : null
  } catch {
    return null
  }
}

function clearExpiredGuestStorage(uid: string) {
  clearLocalLearnerState(uid)
  try {
    localStorage.removeItem(LS_GUEST_TOKEN)
    localStorage.removeItem(`mednexus-pending-sync:${uid}`)
    localStorage.removeItem(`mednexus-sync-version:${uid}`)
    sessionStorage.clear()
  } catch {}
}

async function getSessionAccount(): Promise<SessionAccount | null | undefined> {
  try {
    const res = await fetch("/api/auth/session", { signal: AbortSignal.timeout(6000) })
    if (res.status === 401 || res.status === 403) return null
    if (!res.ok) return undefined
    return await res.json() as SessionAccount
  } catch {
    return undefined
  }
}

async function validateGuestSession(token: string): Promise<
  { state: "valid"; account: GuestSessionAccount } | { state: "expired" } | { state: "unavailable" }
> {
  try {
    const response = await fetch("/api/auth/guest", {
      headers: { "x-guest-token": token },
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    })
    if (response.status === 401) return { state: "expired" }
    if (!response.ok) return { state: "unavailable" }
    return { state: "valid", account: await response.json() as GuestSessionAccount }
  } catch {
    return { state: "unavailable" }
  }
}

type RemoteProgress = { name: string; progress?: UserProgress; version: number; unchanged: boolean }

async function apiGet(auth: AuthHeader, knownVersion?: number): Promise<RemoteProgress | null> {
  try {
    const headers: Record<string, string> = {}
    if (auth) headers[auth.key] = auth.value
    const query = Number.isSafeInteger(knownVersion) ? `?version=${knownVersion}` : ""
    const res = await fetch(`/api/sync${query}`, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    })
    if (!res.ok) return null
    const data = await res.json()
    return {
      name: data.name,
      progress: data.unchanged ? undefined : { ...EMPTY_PROGRESS, ...data.progress },
      version: data.version ?? 0,
      unchanged: data.unchanged === true,
    }
  } catch {
    return null
  }
}

type SyncResult = { ok: boolean; version?: number; conflict?: boolean }

async function apiPost(name: string, mutation: SyncMutation, baseVersion: number, auth: AuthHeader): Promise<SyncResult> {
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" }
    if (auth) headers[auth.key] = auth.value
    const res = await fetch("/api/sync", {
      method: "POST",
      headers,
      body: JSON.stringify({ name, baseVersion, ...mutation }),
      signal: AbortSignal.timeout(6000),
    })
    const data = await res.json().catch(() => ({}))
    return { ok: res.ok, version: data.version, conflict: res.status === 409 }
  } catch {
    return { ok: false }
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [cloudEnabled, setCloudEnabled] = useState(false)
  const [requiresPasswordUpdate, setRequiresPasswordUpdate] = useState(false)
  const [progress, setProgress] = useState<UserProgress>(EMPTY_PROGRESS)

  const userRef = useRef(user)
  userRef.current = user
  const progressRef = useRef(progress)
  progressRef.current = progress
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Holds the auth header sent with every sync/update-password request.
  // Updated on login, enterApp, and signOut.
  const tokenRef = useRef<AuthHeader>(null)
  const syncVersionRef = useRef(0)
  const snapshotVersionRef = useRef<number | undefined>(undefined)
  const pendingMutations = useRef<SyncMutation[]>([])
  const pendingSyncStorageKey = (uid: string) => `mednexus-pending-sync:${uid}`
  const persistPendingMutations = () => {
    const uid = userRef.current?.uid
    if (!uid) return
    try { localStorage.setItem(pendingSyncStorageKey(uid), JSON.stringify(pendingMutations.current)) } catch {}
  }
  const restorePendingMutations = (uid: string) => {
    try {
      const stored = JSON.parse(localStorage.getItem(pendingSyncStorageKey(uid)) ?? "[]")
      pendingMutations.current = Array.isArray(stored) ? stored.map(item => ({ ...item, mutationId: item.mutationId ?? crypto.randomUUID() })) : []
    } catch { pendingMutations.current = [] }
  }
  const syncVersionStorageKey = (uid: string) => `mednexus-sync-version:${uid}`
  const storedSyncVersion = (uid: string) => {
    const raw = localStorage.getItem(syncVersionStorageKey(uid))
    if (raw === null) return undefined
    const version = Number(raw)
    return Number.isSafeInteger(version) && version >= 0 ? version : undefined
  }

  const syncInFlightRef = useRef<Promise<boolean> | null>(null)
  const flushProgress = useCallback((): Promise<boolean> => {
    if (syncInFlightRef.current) return syncInFlightRef.current
    const owner = userRef.current
    if (!owner || owner.role !== "user" || !navigator.onLine) return Promise.resolve(false)
    const auth = tokenRef.current
    const task = (async () => {
      while (pendingMutations.current.length && userRef.current?.uid === owner.uid) {
        // Keep the durable queue intact until the server acknowledges this ID.
        const mutation = pendingMutations.current[0]
        let result = await apiPost(owner.name, mutation, syncVersionRef.current, auth)
        if (userRef.current?.uid !== owner.uid) return false
        if (result.conflict && result.version !== undefined) {
          syncVersionRef.current = result.version
          result = await apiPost(owner.name, mutation, result.version, auth)
        }
        if (userRef.current?.uid !== owner.uid) return false
        if (!result.ok || result.version === undefined) {
          setCloudEnabled(false)
          return false
        }
        syncVersionRef.current = result.version
        if (pendingMutations.current[0] === mutation) pendingMutations.current.shift()
        persistPendingMutations()
        try { localStorage.setItem(syncVersionStorageKey(owner.uid), String(result.version)) } catch {}
      }
      setCloudEnabled(true)
      return true
    })()
    syncInFlightRef.current = task
    void task.finally(() => { if (syncInFlightRef.current === task) syncInFlightRef.current = null })
    return task
  }, [])

  const scheduleSync = useCallback((name: string, mutation: SyncMutation, delayMs = 1000) => {
    if (userRef.current?.role !== "user") return
    const queued = { ...mutation, mutationId: crypto.randomUUID() }
    // Navigation updates replace only an unsent session-only patch.
    const last = pendingMutations.current.at(-1)
    if (!syncInFlightRef.current && last?.patch && mutation.patch &&
        Object.keys(last.patch).length === 1 && Object.keys(mutation.patch).length === 1 &&
        (("savedQuizSession" in last.patch && "savedQuizSession" in mutation.patch) ||
         ("savedReviewSession" in last.patch && "savedReviewSession" in mutation.patch))) {
      pendingMutations.current[pendingMutations.current.length - 1] = queued
    } else pendingMutations.current.push(queued)
    persistPendingMutations()
    if (syncTimer.current) clearTimeout(syncTimer.current)
    syncTimer.current = setTimeout(() => void flushProgress(), delayMs)
  }, [flushProgress])

  const mutateProgress = useCallback((update: (previous: UserProgress) => UserProgress) => {
    const next = update(progressRef.current)
    progressRef.current = next
    setProgress(next)
  }, [])

  const saveReviewSession = useCallback((session: ReviewSession | null) => {
    const owner = userRef.current
    if (!owner || (session && session.userId !== owner.uid)) return
    mutateProgress(previous => {
      const next = { ...previous, savedReviewSession: session }
      saveLocal(owner.uid, next)
      return next
    })
    scheduleSync(owner.name, { patch: { savedReviewSession: session } })
  }, [scheduleSync, mutateProgress])

  const saveActiveQuizSession = useCallback((session: QuizSession | null) => {
    const owner = userRef.current
    if (!owner || (session && session.userId !== owner.uid)) return
    mutateProgress(previous => {
      const next = { ...previous, savedQuizSession: session }
      saveLocal(owner.uid, next)
      return next
    })
    scheduleSync(owner.name, { patch: { savedQuizSession: session } })
  }, [scheduleSync, mutateProgress])

  useEffect(() => {
    if (!authReady || user?.role !== "user") return
    const ownerId = user.uid
    let cancelled = false
    let refreshing = false
    const refreshProgress = async () => {
      if (refreshing || !navigator.onLine || document.visibilityState === "hidden") return
      refreshing = true
      try {
        await flushProgress()
        if (cancelled || userRef.current?.uid !== ownerId) return
        // Compare against the last snapshot applied here, not the version of
        // our last write: another device may have changed the other fields.
        const remote = await apiGet(tokenRef.current, snapshotVersionRef.current)
        if (cancelled || userRef.current?.uid !== ownerId) return
        if (!remote) { setCloudEnabled(false); return }
        if (remote.unchanged) { setCloudEnabled(pendingMutations.current.length === 0); return }
        if (!remote.progress || remote.version < syncVersionRef.current) return
        snapshotVersionRef.current = remote.version
        syncVersionRef.current = remote.version
        const acknowledged = new Set((remote.progress as UserProgress & { _syncMutationIds?: string[] })._syncMutationIds ?? [])
        pendingMutations.current = pendingMutations.current.filter(m => !m.mutationId || !acknowledged.has(m.mutationId))
        persistPendingMutations()
        const next = applyPendingMutations(remote.progress, pendingMutations.current)
        progressRef.current = next
        saveLocal(ownerId, next, pendingMutations.current.length === 0 ? remote.version : undefined)
        setProgress(next)
        setCloudEnabled(pendingMutations.current.length === 0)
      } finally { refreshing = false }
    }
    void refreshProgress()
    // Retry durable writes after transient failures without polling for snapshots.
    const pendingRetry = window.setInterval(() => {
      if (pendingMutations.current.length && document.visibilityState === "visible") void flushProgress()
    }, 30_000)
    window.addEventListener("online", refreshProgress)
    window.addEventListener("focus", refreshProgress)
    document.addEventListener("visibilitychange", refreshProgress)
    const persistOnLeave = () => { persistPendingMutations(); void flushProgress() }
    window.addEventListener("pagehide", persistOnLeave)
    return () => {
      cancelled = true
      window.clearInterval(pendingRetry)
      window.removeEventListener("online", refreshProgress)
      window.removeEventListener("focus", refreshProgress)
      document.removeEventListener("visibilitychange", refreshProgress)
      window.removeEventListener("pagehide", persistOnLeave)
    }
  }, [authReady, user?.uid, user?.role, flushProgress])

  useEffect(() => {
    async function init() {
      const uid = typeof window !== "undefined" ? localStorage.getItem(LS_UID) : null
      const name = typeof window !== "undefined" ? localStorage.getItem(LS_NAME) ?? "Clinician" : "Clinician"
      const role = (typeof window !== "undefined" ? localStorage.getItem(LS_ROLE) : null) as UserRole | null
      const status = typeof window !== "undefined" ? localStorage.getItem(LS_STATUS) ?? undefined : undefined
      const needsPwUpdate = typeof window !== "undefined" ? localStorage.getItem(LS_REQUIRES_PW_UPDATE) === "true" : false
      const classLevel = typeof window !== "undefined" ? localStorage.getItem(LS_CLASS_LEVEL) ?? undefined : undefined
      if (uid) {
        restorePendingMutations(uid)
        // Restore auth header from localStorage
        const guestToken = localStorage.getItem(LS_GUEST_TOKEN)
        const userToken = localStorage.getItem(LS_USER_TOKEN)
        if (role === "user") {
          tokenRef.current = userToken ? { key: "x-session-token", value: userToken } : null
        } else if (guestToken) {
          tokenRef.current = { key: "x-guest-token", value: guestToken }
        } else if (userToken) {
          tokenRef.current = { key: "x-session-token", value: userToken }
        }

        if (role === "user") {
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            const { progress: local, version } = loadLocalSnapshot(uid)
            snapshotVersionRef.current = version
            syncVersionRef.current = version ?? storedSyncVersion(uid) ?? 0
            setUser({ uid, name, role: "user", sessionVerified: false, status, classLevel, level: classLevel })
            setProgress(local)
            setRequiresPasswordUpdate(needsPwUpdate)
            setCloudEnabled(false)
            setAuthReady(true)
            return
          }
          // A registered account is restored only from the HttpOnly cookie.
          // Locally persisted identity and role data are never authoritative.
          const account = await getSessionAccount()
          if (account === undefined) {
            const { progress: local, version } = loadLocalSnapshot(uid)
            snapshotVersionRef.current = version
            syncVersionRef.current = version ?? storedSyncVersion(uid) ?? 0
            setUser({ uid, name, role: "user", sessionVerified: false, status, classLevel, level: classLevel })
            setProgress(local)
            setRequiresPasswordUpdate(needsPwUpdate)
            setCloudEnabled(false)
            setAuthReady(true)
            return
          }
          if (!account) {
            clearLocalLearnerState(uid)
            tokenRef.current = null
            setUser(null)
            setProgress(EMPTY_PROGRESS)
            setRequiresPasswordUpdate(false)
            setAuthReady(true)
            return
          }

          const { progress: local, version } = loadLocalSnapshot(account.uid)
          snapshotVersionRef.current = version
          syncVersionRef.current = version ?? storedSyncVersion(account.uid) ?? 0
          const appUser: AppUser = {
            uid: account.uid,
            name: account.name,
            role: "user",
            serverRole: account.role,
            canAccessAdmin: account.canAccessAdmin,
            sessionVerified: true,
            status: account.status,
            classLevel: account.classLevel,
            level: account.classLevel,
          }
          try {
            localStorage.setItem(LS_UID, account.uid)
            localStorage.setItem(LS_NAME, account.name)
            localStorage.setItem(LS_STATUS, account.status)
            localStorage.setItem(LS_CLASS_LEVEL, account.classLevel)
          } catch {}
          setUser(appUser)
          setProgress(local)
          setRequiresPasswordUpdate(needsPwUpdate)

          setAuthReady(true)
          return
        }

        const expiry = guestTokenExpiry(guestToken)
        if (!guestToken || expiry === null || expiry <= Date.now()) {
          clearExpiredGuestStorage(uid)
          tokenRef.current = null
          pendingMutations.current = []
          setUser(null)
          setProgress(EMPTY_PROGRESS)
          setCloudEnabled(false)
          setRequiresPasswordUpdate(false)
          setAuthReady(true)
          return
        }

        let guestName = name
        let guestLevel = classLevel
        if (navigator.onLine) {
          const validation = await validateGuestSession(guestToken)
          if (validation.state === "expired") {
            clearExpiredGuestStorage(uid)
            tokenRef.current = null
            pendingMutations.current = []
            setUser(null)
            setProgress(EMPTY_PROGRESS)
            setCloudEnabled(false)
            setRequiresPasswordUpdate(false)
            setAuthReady(true)
            return
          }
          if (validation.state === "valid") {
            guestName = validation.account.name
            guestLevel = validation.account.classLevel
            try {
              localStorage.setItem(LS_NAME, guestName)
              localStorage.setItem(LS_CLASS_LEVEL, guestLevel)
            } catch {}
          }
        }

        const local = loadLocal(uid)
        const appUser: AppUser = { uid, name: guestName, role: "guest", status: status ?? undefined, classLevel: guestLevel }
        setUser(appUser)
        setProgress(local)
        setRequiresPasswordUpdate(needsPwUpdate)
        setAuthReady(true)
        setCloudEnabled(false)
      } else {
        setAuthReady(true)
      }
    }
    init()
  }, [])

  useEffect(() => {
    if (authReady && user && navigator.onLine && pendingMutations.current.length) scheduleSync(user.name, {})
  }, [authReady, scheduleSync, user])

  useEffect(() => {
    const retryPendingSync = () => {
      const current = userRef.current
      if (current && pendingMutations.current.length) scheduleSync(current.name, {})
    }
    window.addEventListener("online", retryPendingSync)
    return () => window.removeEventListener("online", retryPendingSync)
  }, [scheduleSync, mutateProgress])

  const enterApp = useCallback(async (name: string, classLevel: string) => {
    const trimmed = name.trim() || "Clinician"
    const trimmedLevel = classLevel.trim()

    let uid: string
    let sessionToken: string | null = null

    try {
      const res = await fetch("/api/auth/guest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, classLevel: trimmedLevel }),
        signal: AbortSignal.timeout(8000),
      })
      if (res.ok) {
        const data = await res.json()
        uid = data.uid
        sessionToken = data.sessionToken ?? null
      } else {
        uid = `guest_${crypto.randomUUID()}`
      }
    } catch {
      uid = `guest_${crypto.randomUUID()}`
    }

    try {
      localStorage.setItem(LS_UID, uid)
      localStorage.setItem(LS_NAME, trimmed)
      localStorage.setItem(LS_ROLE, "guest")
      localStorage.setItem(LS_CLASS_LEVEL, trimmedLevel)
      localStorage.removeItem(LS_REQUIRES_PW_UPDATE)
      localStorage.removeItem(LS_USER_TOKEN)
      if (sessionToken) localStorage.setItem(LS_GUEST_TOKEN, sessionToken)
    } catch {}

    tokenRef.current = sessionToken ? { key: "x-guest-token", value: sessionToken } : null

    const appUser: AppUser = { uid, name: trimmed, role: "guest", classLevel: trimmedLevel }
    setUser(appUser)
    setProgress(EMPTY_PROGRESS)
    setRequiresPasswordUpdate(false)

    const result = await apiPost(trimmed, { patch: EMPTY_PROGRESS }, 0, tokenRef.current)
    if (result.ok) {
      syncVersionRef.current = result.version ?? 0
      setCloudEnabled(true)
    }
  }, [])

  const loginUser = useCallback(async (indexNumber: string, password: string) => {
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ indexNumber, password }),
      })
      const data = await res.json()
      if (!res.ok) return { ok: false, error: data.error ?? "Login failed" }

      const { uid, name, requiresPasswordUpdate: needsPw, sessionToken: userToken } = data
      rememberIndexNumber(data.indexNumber)
      try {
        localStorage.setItem(LS_UID, uid)
        localStorage.setItem(LS_NAME, name)
        localStorage.setItem(LS_ROLE, "user")
        localStorage.setItem(LS_REQUIRES_PW_UPDATE, needsPw ? "true" : "false")
        if (data.status) localStorage.setItem(LS_STATUS, data.status)
        localStorage.removeItem(LS_GUEST_TOKEN)
        if (userToken) localStorage.setItem(LS_USER_TOKEN, userToken)
      } catch {}

      tokenRef.current = userToken ? { key: "x-session-token", value: userToken } : null

      // Resolve UI metadata through the cookie-backed session endpoint rather
      // than trusting a role returned to, or persisted by, the client.
      const account = await getSessionAccount()
      const accountUid = account?.uid ?? uid
      restorePendingMutations(accountUid)
      const { progress: local, version } = loadLocalSnapshot(accountUid)
      snapshotVersionRef.current = version
      syncVersionRef.current = version ?? storedSyncVersion(accountUid) ?? 0
      const appUser: AppUser = {
        uid: accountUid,
        name: account?.name ?? name,
        role: "user",
        serverRole: account?.role,
        canAccessAdmin: account?.canAccessAdmin,
        sessionVerified: Boolean(account),
        status: account?.status ?? data.status,
        indexNumber: data.indexNumber,
        classLevel: account?.classLevel,
        level: account?.classLevel,
      }
      setUser(appUser)
      setProgress(local)
      setRequiresPasswordUpdate(!!needsPw)
      setCloudEnabled(false)

      return { ok: true }
    } catch {
      return { ok: false, error: "Network error" }
    }
  }, [])

  const registerUser = useCallback(async (name: string, level: string, indexNumber: string, password: string) => {
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, level, indexNumber, password }),
      })
      const data = await res.json()
      if (!res.ok) return { ok: false, error: data.error }
      return { ok: true, status: data.status }
    } catch {
      return { ok: false, error: "Network error" }
    }
  }, [])

  const updatePassword = useCallback(async (newPassword: string) => {
    const uid = userRef.current?.uid
    if (!uid) return { ok: false, error: "Not logged in" }
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" }
      const auth = tokenRef.current
      if (auth) headers[auth.key] = auth.value
      const res = await fetch("/api/auth/update-password", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ uid, newPassword }),
      })
      const data = await res.json()
      if (!res.ok) return { ok: false, error: data.error }
      setRequiresPasswordUpdate(false)
      try { localStorage.setItem(LS_REQUIRES_PW_UPDATE, "false") } catch {}
      return { ok: true }
    } catch {
      return { ok: false, error: "Network error" }
    }
  }, [])

  const signOutUser = useCallback(() => {
    void fetch("/api/auth/logout", { method: "POST" })
    if (syncTimer.current) clearTimeout(syncTimer.current)
    tokenRef.current = null
    try {
      localStorage.removeItem(LS_UID)
      localStorage.removeItem(LS_NAME)
      localStorage.removeItem(LS_ROLE)
      localStorage.removeItem(LS_STATUS)
      localStorage.removeItem(LS_REQUIRES_PW_UPDATE)
      localStorage.removeItem(LS_CLASS_LEVEL)
      localStorage.removeItem(LS_GUEST_TOKEN)
      localStorage.removeItem(LS_USER_TOKEN)
      // Clear all sessionStorage as a defensive sweep
      sessionStorage.clear()
    } catch {}
    setUser(null)
    setProgress(EMPTY_PROGRESS)
    setCloudEnabled(false)
    setRequiresPasswordUpdate(false)
    // Hard redirect so all React state (including AdminContext) is fully torn down
    window.location.href = "/"
  }, [])

  useEffect(() => {
    if (user?.role !== "guest") return
    const token = localStorage.getItem(LS_GUEST_TOKEN)
    const expiresAt = guestTokenExpiry(token)
    const expireGuest = () => {
      clearExpiredGuestStorage(user.uid)
      signOutUser()
    }
    if (!token || expiresAt === null || expiresAt <= Date.now()) {
      expireGuest()
      return
    }

    const verifyLiveGuest = async () => {
      if (!navigator.onLine) return
      const validation = await validateGuestSession(token)
      if (validation.state === "expired") expireGuest()
    }
    const expiryTimer = window.setTimeout(expireGuest, Math.min(expiresAt - Date.now(), 2_147_483_647))
    const validationTimer = window.setInterval(() => void verifyLiveGuest(), 5 * 60_000)
    window.addEventListener("online", verifyLiveGuest)
    window.addEventListener("focus", verifyLiveGuest)
    return () => {
      window.clearTimeout(expiryTimer)
      window.clearInterval(validationTimer)
      window.removeEventListener("online", verifyLiveGuest)
      window.removeEventListener("focus", verifyLiveGuest)
    }
  }, [signOutUser, user])

  const updateName = useCallback(async (name: string) => {
    const trimmed = name.trim() || "Clinician"
    const u = userRef.current
    if (!u) return
    try { localStorage.setItem(LS_NAME, trimmed) } catch {}
    const updated = { ...u, name: trimmed }
    setUser(updated)
    scheduleSync(trimmed, {})
  }, [scheduleSync, mutateProgress])

  const toggleFlag = useCallback(
    (questionId: string) => {
      mutateProgress((prev) => {
        const has = prev.flaggedQuestionIds.includes(questionId)
        const flaggedQuestionIds = has
          ? prev.flaggedQuestionIds.filter((id) => id !== questionId)
          : [...prev.flaggedQuestionIds, questionId]
        const next = { ...prev, flaggedQuestionIds }
        const u = userRef.current
        if (u) { saveLocal(u.uid, next); scheduleSync(u.name, { patch: { flaggedQuestionIds } }) }
        return next
      })
    },
    [scheduleSync, mutateProgress],
  )

  const clearWeakAreas = useCallback(
    (mode: "trial" | "exam") => {
      mutateProgress((prev) => {
        // Derive the weak question IDs for this mode (mirrors getWeakAreaQuestions logic)
        const modeHistory = prev.history.filter((e) => e.mode === mode)
        const latestByQuestion = new Map<string, HistoryEntry>()
        for (const entry of modeHistory) {
          const existing = latestByQuestion.get(entry.questionId)
          if (!existing || entry.timestamp > existing.timestamp) {
            latestByQuestion.set(entry.questionId, entry)
          }
        }
        const weakIds = new Set<string>()
        for (const [qId, entry] of latestByQuestion) {
          if (!entry.isCorrect) weakIds.add(qId)
        }
        // Strip every history entry that contributed to a weak-area flag in this mode
        const history = prev.history.filter(
          (e) => !(e.mode === mode && weakIds.has(e.questionId)),
        )
        const next: UserProgress = { ...prev, history }
        const u = userRef.current
        if (u) { saveLocal(u.uid, next); scheduleSync(u.name, { deleteHistory: { mode, questionIds: [...weakIds] } }) }
        return next
      })
    },
    [scheduleSync, mutateProgress],
  )

  const recordHistory = useCallback(
    (entries: HistoryEntry[], checkpoint?: QuizSession) => {
      if (entries.length === 0) return
      mutateProgress((prev) => {
        const recorded = new Set(prev.history.map(entry => entry.id))
        entries = entries.filter(entry => !recorded.has(entry.id))
        if (!entries.length) return prev
        const answered = entries.filter((e) => e.selectedOption !== null)
        const correct = answered.filter((e) => e.isCorrect).length
        const trial = countTrialAnswers(entries)
        const trialStats = prev.trialStats ? { answered: prev.trialStats.answered + trial.answered, correct: prev.trialStats.correct + trial.correct } : undefined
        const next: UserProgress = {
          ...prev,
          ...(checkpoint ? { savedQuizSession: checkpoint } : {}),
          trialStats,
          totalAnswered: prev.totalAnswered + answered.length,
          totalCorrect: prev.totalCorrect + correct,
          streak: nextStreak(prev),
          lastStudyDate: todayStr(),
          history: [...entries, ...prev.history].slice(0, 500),
          srsData: updateSrsFromHistory(prev.srsData ?? {}, entries),
        }
        const u = userRef.current
        if (u) { saveLocal(u.uid, next); scheduleSync(u.name, {
          patch: { streak: next.streak, lastStudyDate: next.lastStudyDate, srsData: next.srsData, ...(checkpoint ? { savedQuizSession: checkpoint } : {}) },
          increments: { totalAnswered: answered.length, totalCorrect: correct },
          events: { history: entries },
        }, checkpoint ? 10_000 : undefined) }
        return next
      })
    },
    [scheduleSync, mutateProgress],
  )

  const saveExamScore = useCallback(
    (score: ExamScore) => {
      mutateProgress((prev) => {
        const next: UserProgress = {
          ...prev,
          examScores: [score, ...(prev.examScores ?? [])].slice(0, 100),
        }
        const u = userRef.current
        if (u) { saveLocal(u.uid, next); scheduleSync(u.name, { events: { examScores: [score] } }) }
        return next
      })
    },
    [scheduleSync, mutateProgress],
  )

  const markNotificationsRead = useCallback(() => {
    mutateProgress((prev) => {
      const now = Date.now()
      const next: UserProgress = { ...prev, notificationsLastRead: now }
      const u = userRef.current
      if (u) { saveLocal(u.uid, next); scheduleSync(u.name, { patch: { notificationsLastRead: now } }) }
      return next
    })
  }, [scheduleSync, mutateProgress])

  const toggleMuteNotificationType = useCallback((type: string) => {
    mutateProgress((prev) => {
      const muted = prev.mutedNotificationTypes ?? []
      const next: UserProgress = {
        ...prev,
        mutedNotificationTypes: muted.includes(type) ? muted.filter((t) => t !== type) : [...muted, type],
      }
      const u = userRef.current
      if (u) { saveLocal(u.uid, next); scheduleSync(u.name, { patch: { mutedNotificationTypes: next.mutedNotificationTypes } }) }
      return next
    })
  }, [scheduleSync, mutateProgress])

  const toggleFavoriteModule = useCallback((module: string) => {
    mutateProgress((prev) => {
      const favs = prev.favoriteModules ?? []
      const next: UserProgress = {
        ...prev,
        favoriteModules: favs.includes(module) ? favs.filter((m) => m !== module) : [...favs, module],
      }
      const u = userRef.current
      if (u) { saveLocal(u.uid, next); scheduleSync(u.name, { patch: { favoriteModules: next.favoriteModules } }) }
      return next
    })
  }, [scheduleSync, mutateProgress])

  const value: AppContextValue = {
    user,
    authReady,
    cloudEnabled,
    saveReviewSession,
    saveActiveQuizSession,
    flushProgress,
    requiresPasswordUpdate,
    progress,
    enterApp,
    loginUser,
    registerUser,
    updatePassword,
    signOutUser,
    updateName,
    toggleFlag,
    recordHistory,
    clearWeakAreas,
    saveExamScore,
    markNotificationsRead,
    toggleMuteNotificationType,
    toggleFavoriteModule,
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error("useApp must be used within AppProvider")
  return ctx
}

