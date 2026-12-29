import { Link } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { badgeText } from "@/lib/notifications";
import { useNotifications } from "@/lib/use-notifications";
export function NotificationBadge({count}:{count:number}) {
  const text=badgeText(count);
  return text ? <span data-testid="notification-badge" className="rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">{text}</span> : null;
}
export function NotificationBell() {
  const {t}=useI18n();const {counts}=useNotifications();
  return <Link to="/notifications" aria-label={t("notifications")} className="absolute top-3 right-28 z-[60] flex h-8 items-center gap-0.5 rounded-full border border-border bg-card/90 px-2 shadow-xs"><Bell className="h-4 w-4"/><NotificationBadge count={counts.all}/></Link>;
}
