import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Gift } from "lucide-react";
import { LoadNote } from "@/components/LoadNote";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { inTime, useLoad } from "@/lib/load";
import { getAnnouncement,getGuestAnnouncement } from "@/lib/notifications.functions";
import { useNotifications } from "@/lib/use-notifications";
import { useStore } from "@/lib/store";
export const Route=createFileRoute("/promotions/$id")({head:()=>({meta:[{title:"Announcement — Mochi's Little Kitchen"},{name:"description",content:"Café announcements and sample promotions."},{property:"og:title",content:"Announcement — Mochi's Little Kitchen"},{property:"og:description",content:"Café announcements and sample promotions."},{property:"og:type",content:"website"},{name:"twitter:card",content:"summary"}]}),component:PromotionPage});
function PromotionPage(){
 const {id}=Route.useParams();const {t,lang}=useI18n();const {user}=useAuth();const {owner}=useNotifications();const {notificationGuestToken}=useStore();
 const member=useServerFn(getAnnouncement),guest=useServerFn(getGuestAnnouncement);
 const query=useQuery({queryKey:["announcement",owner,id],enabled:!!owner,queryFn:()=>inTime(user?member({data:{id}}):guest({data:{id,guestToken:notificationGuestToken??""}}))});
 const a=query.data;const load=useLoad(query);
 return <div className="min-h-full bg-muted p-4 pt-14"><Link to="/notifications" className="text-xs font-bold text-primary">← {t("nBack")}</Link>{load.state!=="ready"?<LoadNote load={load} loading={t("nPromoLoading")} failed={t("nPromoError")}/>:!a?<p className="mt-5">{t("nEnded")}</p>:<article className="mt-5 rounded-xl bg-card p-5"><Gift className="mb-4 h-12 w-12 text-primary"/>{a.is_demo&&<p className="mb-3 rounded-lg bg-secondary p-2 text-xs font-bold">{t("nDemo")}</p>}<h1 className="font-hand text-2xl text-ink">{lang==="zh"?a.title_zh:a.title_en}</h1><p className="mt-3 text-sm">{lang==="zh"?a.summary_zh:a.summary_en}</p><p className="mt-3 text-xs text-muted-foreground">{new Date(a.starts_at).toLocaleDateString(lang==="zh"?"zh-CN":"en-MY",{timeZone:"Asia/Kuala_Lumpur"})} — {new Date(a.ends_at).toLocaleDateString(lang==="zh"?"zh-CN":"en-MY",{timeZone:"Asia/Kuala_Lumpur"})}</p><p className="mt-5 whitespace-pre-line text-sm leading-6">{lang==="zh"?a.body_zh:a.body_en}</p><Link to={a.cta_path==="/membership"?"/membership":"/menu"} className="mt-6 block rounded-full bg-primary py-3 text-center text-sm font-bold text-primary-foreground">{t("nBrowse")}</Link></article>}</div>;
}
