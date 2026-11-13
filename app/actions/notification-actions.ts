"use server";

import { and, desc, eq, sql } from "drizzle-orm";
import { auth } from "@/auth";
import { db } from "@/db";
import { notifications, type NotificationType } from "@/db/schema";
import { actionErrorMessage } from "@/lib/action-error";

export interface NotificationFeedItem {
  id: number;
  type: NotificationType;
  title: string;
  message: string;
  link: string;
  isRead: boolean;
  createdAt: string;
  studentId: string | null;
}

export type NotificationActionResult<T> =
  | { success: true; data: T }
  | {
      success: false;
      status: "UNAUTHORIZED" | "FORBIDDEN" | "VALIDATION_FAILED" | "DATABASE_ERROR";
      message: string;
    };

type StaffSession =
  | { ok: true; userId: string }
  | { ok: false; status: "UNAUTHORIZED" | "FORBIDDEN"; message: string };

async function getStaffSession(): Promise<StaffSession> {
  const session = await auth();
  if (!session?.user?.id) {
    return {
      ok: false,
      status: "UNAUTHORIZED",
      message: "Oturum açmanız gerekiyor.",
    };
  }
  if (session.user.role !== "teacher" && session.user.role !== "admin") {
    return {
      ok: false,
      status: "FORBIDDEN",
      message: "Bu işlem için öğretmen yetkisi gerekli.",
    };
  }
  return { ok: true, userId: session.user.id };
}

export async function getMyNotificationsFeed(): Promise<
  NotificationActionResult<{
    items: NotificationFeedItem[];
    unreadCount: number;
  }>
> {
  const ctx = await getStaffSession();
  if (ctx.ok === false) {
    return { success: false, status: ctx.status, message: ctx.message };
  }

  try {
    const [rows, unreadRows] = await Promise.all([
      db
        .select({
          id: notifications.id,
          type: notifications.type,
          title: notifications.title,
          message: notifications.message,
          link: notifications.link,
          isRead: notifications.isRead,
          createdAt: notifications.createdAt,
          studentId: notifications.studentId,
        })
        .from(notifications)
        .where(eq(notifications.userId, ctx.userId))
        .orderBy(desc(notifications.createdAt))
        .limit(40),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(notifications)
        .where(
          and(
            eq(notifications.userId, ctx.userId),
            eq(notifications.isRead, false),
          ),
        ),
    ]);

    return {
      success: true,
      data: {
        items: rows.map((row) => ({
          id: row.id,
          type: row.type,
          title: row.title,
          message: row.message,
          link: row.link,
          isRead: row.isRead,
          createdAt: row.createdAt.toISOString(),
          studentId: row.studentId,
        })),
        unreadCount: unreadRows[0]?.count ?? 0,
      },
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}

export async function markNotificationAsRead(
  notificationId: number,
): Promise<NotificationActionResult<{ id: number }>> {
  const ctx = await getStaffSession();
  if (ctx.ok === false) {
    return { success: false, status: ctx.status, message: ctx.message };
  }
  if (!Number.isInteger(notificationId) || notificationId <= 0) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: "Geçersiz bildirim.",
    };
  }

  try {
    // `strict: false` nedeniyle drizzle'ın update tipi `isRead` alanını
    // tanımıyor; bu yüzden ham SQL kullanıyoruz.
    await db.execute(sql`
      UPDATE notifications
      SET is_read = true, updated_at = now()
      WHERE id = ${notificationId} AND user_id = ${ctx.userId}
    `);
    return { success: true, data: { id: notificationId } };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}

export async function markAllNotificationsAsRead(): Promise<
  NotificationActionResult<{ done: true }>
> {
  const ctx = await getStaffSession();
  if (ctx.ok === false) {
    return { success: false, status: ctx.status, message: ctx.message };
  }

  try {
    await db.execute(sql`
      UPDATE notifications
      SET is_read = true, updated_at = now()
      WHERE user_id = ${ctx.userId} AND is_read = false
    `);
    return { success: true, data: { done: true } };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}
