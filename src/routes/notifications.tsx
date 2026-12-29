import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Bell, ChevronLeft, Gift, LifeBuoy, ShoppingBag, Megaphone } from "lucide-react";
import { toast } from "sonner";
import { LoadNote, StaleNote } from "@/components/LoadNote";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useLoad } from "@/lib/load";
import { NOTIFICATION_TABS, NOTIFICATION_KEY, notificationGroup, notificationMessage, notificationTarget, type Cursor, type Notification, type NotificationTab } from "@/lib/notifications";
import { useNotifications } from "@/lib/use-notifications";
import { useStore } from "@/lib/store";
export const Route=createFileRoute("/notifications")({
 validateSearch:(s:Record<string,unknown>):{tab?:string}=>({...(typeof s["tab"]==="string"?{tab:s["tab"]}: {})}),
 head:()=>({meta:[{title:"Notifications — Mochi's Little Kitchen"},{name:"description",content:"Your order, reward and café updates."},{property:"og:title",content:"Notifications — Mochi's Little Kitchen"},{property:"og:description",content:"Your order, reward and café updates."},{property:"og:type",content:"website"},{name:"twitter:card",content:"summary"}]}),
 component:NotificationsPage,
});
const tabKeys={all:"nAll",orders:"nOrders",rewards:"nRewards",promotions:"nPromotions",support:"nSupport"} as const;
function NotificationsPage(){
 const {tab:raw}=Route.useSearch();const tab:NotificationTab=NOTIFICATION_TABS.find(v=>v===raw)??"all";
 const {t,lang}=useI18n();const {user}=useAuth();const {owner,load,read,counts,live,online,summary}=useNotifications();
 const {bill,loadOrderDetail}=useStore();const navigate=useNavigate();
 const list=useInfiniteQuery({queryKey:[NOTIFICATION_KEY,owner,tab],queryFn:({pageParam})=>load(tab,pageParam,21,pageParam===null),initialPageParam:null as Cursor|null,getNextPageParam:last=>last.items.length>20?{at:last.items[19]!.at,id:last.items[19]!.id}:undefined,enabled:!!owner,refetchInterval:live?false:20_000});
 const feed=useLoad(list);
 const action=useMutation({mutationFn:async(n:Notification|null)=>{
   // Up to the latest server time anything on this page is from.
   const shown=[summary.data?.now,list.data?.pages[0]?.now].flatMap(at=>at?[at]:[]).sort((a,b)=>Date.parse(a)-Date.parse(b));
   const through=shown.at(-1)??new Date().toISOString();
   if(!n){await read(tab,null,through);return;}
   // Opening an update does not wait for its read mark, and a mark that fails does not stop it.
   void read("all",n.id,through).catch(()=>undefined);
   const target=notificationTarget(n,bill?.id??null);
   if("orderId" in target) {
     const detail=await loadOrderDetail(target.orderId);
     if(!detail){toast(t("nUnavailable"));await navigate({to:"/orders"});return;}
     await navigate({to:target.to,params:{orderId:target.orderId}});
   }
   else if("ticketId" in target)await navigate({to:target.to,params:{ticketId:target.ticketId}});
   else if("id" in target)await navigate({to:target.to,params:{id:target.id}});
   else {if(target.to==="/orders")toast(t("nUnavailable"));await navigate({to:target.to});}
 },onError:(_,n)=>toast.error(t(n?"nOpenError":"nReadError"))});
 const items=[...new Map((list.data?.pages.flatMap(p=>p.items.slice(0,20))??[]).map(n=>[n.id,n])).values()];
 const now=Date.parse(summary.data?.now??new Date().toISOString());
 return <div className="min-h-full bg-muted pb-6">
  <header className="flex h-14 items-center gap-2 bg-card px-4 pr-28"><Link to="/" aria-label={t("tabHome")}><ChevronLeft className="h-5 w-5"/></Link><h1 className="text-base font-bold">{t("notifications")}</h1></header>
  <nav aria-label={t("notifications")} className="no-scrollbar flex overflow-x-auto border-b border-border bg-card">{NOTIFICATION_TABS.map(v=><Link key={v} to="/notifications" search={{tab:v}} aria-current={tab===v?"page":undefined} className={`min-w-[4.75rem] flex-1 px-2 py-3 text-center text-xs whitespace-nowrap ${tab===v?"border-b-2 border-primary font-bold text-primary":"text-muted-foreground"}`}>{t(tabKeys[v])}</Link>)}</nav>
  <div className="px-4">
   <div className="flex justify-end py-3"><button type="button" disabled={action.isPending||counts[tab]===0} onClick={()=>action.mutate(null)} className="text-xs font-bold text-primary disabled:opacity-40">{t("nMarkAll")}</button></div>
   {(!online||!live)&&feed.state==="ready"&&!feed.stale&&<p role="status" className="mb-3 rounded-xl bg-secondary p-3 text-xs">{t(online?"nReconnect":"nOffline")}</p>}
   {!user&&tab==="rewards"?<div className="rounded-xl bg-card p-5 text-center"><Gift className="mx-auto mb-3 h-8 w-8 text-primary"/><p className="text-sm">{t("nGuestRewards")}</p><Link to="/auth" className="mt-4 inline-block rounded-full bg-primary px-5 py-2 text-sm font-bold text-primary-foreground">{t("signIn")}</Link></div>:
   <>
    <LoadNote load={feed} loading={t("nLoading")} failed={t("nError")} className="px-4 py-12"/>
    <StaleNote load={feed} className="mb-3"/>
    {feed.state==="ready"&&items.length===0&&<div className="rounded-xl bg-card p-6 text-center"><Bell className="mx-auto mb-3 h-8 w-8 text-muted-foreground"/><p className="text-sm">{t("nEmpty")}</p></div>}
    {items.map((n,i)=>{
      const group=notificationGroup(n.at,now),before=items[i-1];const Icon=n.category==="orders"?ShoppingBag:n.category==="rewards"?Gift:n.category==="support"?LifeBuoy:Megaphone;
      return <div key={n.id}>{(!before||notificationGroup(before.at,now)!==group)&&<h2 className="mb-2 mt-4 text-xs font-bold text-muted-foreground">{t(group)}</h2>}
       <button type="button" data-testid={`notice-${n.id}`} disabled={action.isPending} onClick={()=>action.mutate(n)} className={`mb-2 grid w-full grid-cols-[2rem_minmax(0,1fr)_0.5rem] gap-2 rounded-xl border border-border p-3 text-left ${n.read_at?"bg-card":"bg-blush-soft"}`}>
        <Icon className="h-5 w-5 text-primary"/><span className="min-w-0"><span className="block text-sm font-bold">{notificationMessage(n,lang,t)}</span>{n.payload["couponRestored"]===true&&<span className="mt-1 block text-xs">{t("nCouponRestored")}</span>}{n.announcement&&<span className="mt-1 block text-[11px] text-muted-foreground">{t("nDemo")}</span>}<span className="mt-2 block text-[10px] text-muted-foreground">{new Date(n.at).toLocaleString(lang==="zh"?"zh-CN":"en-MY",{timeZone:"Asia/Kuala_Lumpur",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"})}</span></span>{!n.read_at&&<span aria-label={t("nUnread")} className="mt-1 h-2 w-2 rounded-full bg-primary"/>}
       </button>
      </div>;
    })}
    {list.hasNextPage&&<button type="button" disabled={list.isFetchingNextPage} onClick={()=>void list.fetchNextPage()} className="mt-3 w-full rounded-full bg-secondary py-3 text-sm font-bold">{t("nMore")}</button>}
    {list.isFetchNextPageError&&<p role="alert" className="mt-2 text-center text-xs text-muted-foreground">{t("moreFailed")}</p>}
   </>}
  </div>
 </div>;
}
