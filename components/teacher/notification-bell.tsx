"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck } from "lucide-react";
import { toast } from "sonner";
import {
  getMyNotificationsFeed,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  type NotificationFeedItem,
} from "@/app/actions/notification-actions";
import {
  ensureSubscribed,
  isRegisteredInDb,
} from "@/lib/push-subscription";

type FilterId = "all" | "unread" | "daily" | "program";

const FILTERS: Array<{ id: FilterId; label: string }> = [
  { id: "all", label: "Tümü" },
  { id: "unread", label: "Okunmamış" },
  { id: "daily", label: "Veri Girişi" },
  { id: "program", label: "Program" },
];

type PushStatus = "checking" | "active" | "inactive" | "unsupported";

function iconMeta(item: NotificationFeedItem): {
  emoji: string;
  chip: string;
} {
  if (item.type === "daily_entry") {
    return {
      emoji: "📝",
      chip: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    };
  }
  if (item.type === "study_plan_progress") {
    if (item.title.startsWith("🎉")) {
      return {
        emoji: "🎉",
        chip: "bg-amber-50 text-amber-700 ring-amber-200",
      };
    }
    return {
      emoji: "✅",
      chip: "bg-indigo-50 text-indigo-700 ring-indigo-200",
    };
  }
  if (item.type === "schedule_approved") {
    return {
      emoji: "👍",
      chip: "bg-sky-50 text-sky-700 ring-sky-200",
    };
  }
  return {
    emoji: "🔔",
    chip: "bg-gray-100 text-gray-600 ring-gray-200",
  };
}

function displayTitle(title: string): string {
  return title.replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}]\s*/u, "");
}

function formatRelative(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diff = Date.now() - date.getTime();
  if (diff < 60_000) return "az önce";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} dk önce`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} sa önce`;
  return date.toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
}

export function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationFeedItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [filter, setFilter] = useState<FilterId>("all");
  const [loading, setLoading] = useState(true);
  const [markingAll, setMarkingAll] = useState(false);
  const [pushStatus, setPushStatus] = useState<PushStatus>("checking");
  const [pushBusy, setPushBusy] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const result = await getMyNotificationsFeed();
      if (result.success === true) {
        setItems(result.data.items);
        setUnreadCount(result.data.unreadCount);
      }
    } catch {
      // Sessizce yoksay; bir sonraki denemede tekrar yüklenir.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      void load();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    void load();
  }, [open, load]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !("Notification" in window) ||
      !("serviceWorker" in navigator)
    ) {
      setPushStatus("unsupported");
      return;
    }
    if (Notification.permission !== "granted") {
      setPushStatus("inactive");
      return;
    }
    let cancelled = false;
    void (async () => {
      const registered = await isRegisteredInDb();
      if (!cancelled) setPushStatus(registered ? "active" : "inactive");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleEnablePush() {
    if (pushBusy) return;
    if (pushStatus === "unsupported") {
      toast.error("Bu tarayıcı bildirimleri desteklemiyor.");
      return;
    }
    setPushBusy(true);
    const result = await ensureSubscribed();
    setPushBusy(false);
    if (result.status === "ok") {
      setPushStatus("active");
      toast.success("Cihaz bildirimleri aktif.");
    } else if (result.status === "permission-denied") {
      toast.error("Bildirim izni verilmedi.");
    } else {
      toast.error(result.message);
    }
  }

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (filter === "unread") return !item.isRead;
      if (filter === "daily") return item.type === "daily_entry";
      if (filter === "program") {
        return (
          item.type === "study_plan_progress" ||
          item.type === "schedule_approved"
        );
      }
      return true;
    });
  }, [items, filter]);

  async function handleOpenItem(item: NotificationFeedItem) {
    setOpen(false);
    if (!item.isRead) {
      setItems((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, isRead: true } : row)),
      );
      setUnreadCount((count) => Math.max(0, count - 1));
      // Yönlendirmeden önce okundu bilgisini kalıcı hale getir.
      try {
        await markNotificationAsRead(item.id);
      } catch {
        // Sessizce yoksay; yönlendirme yine de yapılır.
      }
    }
    router.push(item.link);
  }

  async function handleMarkAll() {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    try {
      const result = await markAllNotificationsAsRead();
      if (result.success === true) {
        setItems((prev) => prev.map((row) => ({ ...row, isRead: true })));
        setUnreadCount(0);
        toast.success("Tüm bildirimler okundu olarak işaretlendi.");
      } else {
        toast.error(result.message);
      }
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div className="relative" ref={wrapperRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={
          unreadCount > 0
            ? `Bildirimler, ${unreadCount} okunmamış`
            : "Bildirimler"
        }
        aria-expanded={open}
        className="relative flex h-11 w-11 items-center justify-center rounded-xl border border-gray-200 bg-white transition active:scale-[0.97] touch-manipulation"
      >
        <Bell aria-hidden="true" className="h-5 w-5 text-gray-600" />
        {unreadCount > 0 ? (
          <span className="absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-black leading-none text-white ring-2 ring-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute top-full right-0 z-50 mt-2 w-[min(21rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-3 py-2">
            <div className="min-w-0">
              <p className="text-sm font-bold text-gray-900">Bildirimler</p>
              <p className="text-[10px] font-semibold text-gray-400">
                {unreadCount > 0
                  ? `${unreadCount} okunmamış bildirim`
                  : "Tümü okundu"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleMarkAll()}
              disabled={markingAll || unreadCount === 0}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-indigo-600 transition hover:bg-indigo-50 disabled:opacity-40 touch-manipulation"
            >
              <CheckCheck aria-hidden="true" className="h-3.5 w-3.5" />
              Tümünü Okundu İşaretle
            </button>
          </div>

          <div className="flex gap-1 overflow-x-auto border-b border-gray-100 px-2 py-1.5">
            {FILTERS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setFilter(option.id)}
                aria-pressed={filter === option.id}
                className={`h-7 shrink-0 rounded-full px-2.5 text-[11px] font-bold transition touch-manipulation ${
                  filter === option.id
                    ? "bg-indigo-600 text-white"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                {option.label}
                {option.id === "unread" && unreadCount > 0
                  ? ` (${unreadCount})`
                  : ""}
              </button>
            ))}
          </div>

          <div className="max-h-[min(60vh,26rem)] overflow-y-auto">
            {loading ? (
              <div className="space-y-2 p-3">
                {[0, 1, 2].map((row) => (
                  <div
                    key={row}
                    className="h-14 animate-pulse rounded-xl bg-gray-100"
                  />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <p className="text-2xl">🔔</p>
                <p className="mt-2 text-xs font-semibold text-gray-500">
                  {filter === "unread"
                    ? "Okunmamış bildirim yok."
                    : "Bu filtrede bildirim yok."}
                </p>
              </div>
            ) : (
              filtered.map((item) => {
                const meta = iconMeta(item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void handleOpenItem(item)}
                    className={`flex w-full items-start gap-2 border-b border-gray-100 px-3 py-2.5 text-left transition last:border-b-0 hover:bg-gray-50 touch-manipulation ${
                      item.isRead ? "bg-white" : "bg-indigo-50/40"
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-base ring-1 ${meta.chip}`}
                      aria-hidden="true"
                    >
                      {meta.emoji}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-2">
                        <span
                          className={`text-xs leading-snug font-bold ${
                            item.isRead ? "text-gray-700" : "text-gray-900"
                          }`}
                        >
                          {displayTitle(item.title)}
                        </span>
                        <span className="mt-0.5 shrink-0 text-[10px] font-semibold text-gray-400">
                          {formatRelative(item.createdAt)}
                        </span>
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-[11px] leading-snug text-gray-600">
                        {item.message}
                      </span>
                    </span>
                    {!item.isRead ? (
                      <span
                        className="mt-1 h-2 w-2 shrink-0 rounded-full bg-indigo-500"
                        aria-label="Okunmadı"
                      />
                    ) : null}
                  </button>
                );
              })
            )}
          </div>

          <div className="border-t border-gray-100 bg-gray-50 px-3 py-2">
            {pushStatus === "active" ? (
              <p className="text-[11px] font-semibold text-emerald-700">
                📲 Cihaz bildirimleri aktif
              </p>
            ) : pushStatus === "checking" ? (
              <p className="text-[11px] font-medium text-gray-400">
                Cihaz bildirimleri kontrol ediliyor…
              </p>
            ) : pushStatus === "unsupported" ? (
              <p className="text-[11px] font-medium text-gray-400">
                Bu tarayıcı cihaz bildirimlerini desteklemiyor.
              </p>
            ) : (
              <button
                type="button"
                onClick={() => void handleEnablePush()}
                disabled={pushBusy}
                className="text-[11px] font-bold text-indigo-600 transition hover:text-indigo-700 disabled:opacity-50 touch-manipulation"
              >
                {pushBusy
                  ? "Açılıyor…"
                  : "📲 Cihaz bildirimlerini aç"}
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
