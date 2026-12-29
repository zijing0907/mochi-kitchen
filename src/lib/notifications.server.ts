import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { feedSchema, type Cursor, type NotificationFeed, type NotificationTab } from "./notifications";
import type { Owner } from "./order-history.server";

export async function notificationFeed(owner: Owner, tab: NotificationTab, cursor: Cursor | null, limit: number, sync: boolean): Promise<NotificationFeed> {
  const args = { p_user: owner.userId as string, p_guest: owner.guestToken as string };
  if (sync) {
    const reminder = await supabaseAdmin.rpc("sync_notification_reminders", args);
    if (reminder.error) { console.error("Notification reminders unavailable", reminder.error); throw new Error("Could not check notifications"); }
  }
  const { data, error } = await supabaseAdmin.rpc("notification_feed", { ...args, p_tab: tab, p_before: cursor?.at as string, p_before_id: cursor?.id as string, p_limit: limit });
  if (error) { console.error("Notification feed unavailable", error); throw new Error("Could not load notifications"); }
  return feedSchema.parse(data);
}
export async function readNotifications(owner: Owner, tab: NotificationTab, id: string | null, through: string) {
  const { error } = await supabaseAdmin.rpc("read_notifications", { p_user: owner.userId as string, p_guest: owner.guestToken as string, p_tab: tab, p_id: id as string, p_through: through });
  if (error) { console.error("Notification read unavailable", error); throw new Error("Could not mark notifications read"); }
}
export async function announcementDetail(owner: Owner, id: string) {
  const { data, error } = await supabaseAdmin.from("announcements").select("id,title_en,title_zh,summary_en,summary_zh,body_en,body_zh,cta_path,is_demo,starts_at,ends_at").eq("id", id).eq("is_active", true).lte("starts_at", new Date().toISOString()).gt("ends_at", new Date().toISOString()).in("audience", ["all", owner.userId ? "members" : "guests"]).maybeSingle();
  if (error) throw new Error("Could not load announcement");
  return data;
}
