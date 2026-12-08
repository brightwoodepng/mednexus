"use client"

import { Bell } from "lucide-react"
import { useApp } from "@/contexts/app-context"
import { useApplicationShell } from "@/components/authenticated-application-shell"

const titles: Record<string, string> = {
  economy: "New reward", store: "Store update", streak: "Streak reward",
  leaderboard: "Rankings update", module_complete: "Module completed",
  discipline_mastery: "Discipline mastered", qbank_milestone: "Question bank milestone",
}

export function DashboardNotification() {
  const { user } = useApp()
  const { latestNotification, notificationUnreadCount, setNotificationOpen } = useApplicationShell()
  if (!notificationUnreadCount || !latestNotification || latestNotification.uid !== user?.uid) return null
  const { item } = latestNotification
  return (
    <section className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4" aria-label="Latest unread notification">
      <Bell className="size-5 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-semibold">{item.title || titles[item.type] || "New notification"}</h2>
        <p className="mt-1 line-clamp-2 whitespace-pre-line break-words text-sm text-muted-foreground">{item.message}</p>
      </div>
      <button type="button" onClick={() => setNotificationOpen(true)} className="min-h-10 shrink-0 rounded-xl border border-border bg-card px-3 text-xs font-semibold hover:bg-muted">
        View notifications{notificationUnreadCount > 1 ? ` (${notificationUnreadCount})` : ""}
      </button>
    </section>
  )
}
