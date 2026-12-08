"use client"

import { Bell } from "lucide-react"
import { useApp } from "@/contexts/app-context"
import { useApplicationShell } from "@/components/authenticated-application-shell"

const titles: Record<string, string> = {
  economy: "New reward", store: "Store update",
  leaderboard: "Rankings update", module_complete: "Module completed",
  discipline_mastery: "Discipline mastered", qbank_milestone: "Question bank milestone",
}

export function DashboardNotification() {
  const { user } = useApp()
  const { latestNotification, notificationUnreadCount, setNotificationOpen } = useApplicationShell()
  if (!notificationUnreadCount || !latestNotification || latestNotification.uid !== user?.uid) return null
  const { item } = latestNotification
  return (
    <section className="relative mb-4 overflow-hidden rounded-2xl bg-gradient-to-r from-indigo-700 via-violet-700 to-fuchsia-700 px-5 py-4 text-white shadow-lg sm:rounded-3xl sm:px-6 sm:py-5" aria-label="Latest unread notification">
      <div aria-hidden className="pointer-events-none absolute -right-6 -top-6 size-28 rounded-full bg-white/10" />
      <div aria-hidden className="pointer-events-none absolute -bottom-8 right-28 size-20 rounded-full bg-white/5" />
      <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/20"><Bell className="size-5" aria-hidden="true" /></span>
          <div className="min-w-0">
            <h2 className="break-words font-bold">{item.title || titles[item.type] || "New notification"}</h2>
            <p className="mt-1 line-clamp-2 whitespace-pre-line break-words text-sm text-white/85">{item.message}</p>
          </div>
        </div>
        <button type="button" onClick={() => setNotificationOpen(true)} className="min-h-10 shrink-0 self-start rounded-xl bg-white/20 px-4 text-sm font-semibold hover:bg-white/30">
          View notifications
        </button>
      </div>
    </section>
  )
}
