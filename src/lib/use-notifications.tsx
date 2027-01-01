import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useLocation } from "@tanstack/react-router";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useAuth } from "./auth";
import { useI18n } from "./i18n";
import { FALLBACK_POLL_MS, STALE_ON_JOIN_MS, useLiveOrders, type RingReason } from "./live-orders";
import { inTime } from "./load";
import { getNotifications, getGuestNotifications, markNotificationsRead, markGuestNotificationsRead } from "./notifications.functions";
import { BAD_NEWS, EMPTY_COUNTS, NOTIFICATION_KEY, UNREAD_KEY, notificationMessage, shouldToast, type NotificationTab, type Cursor } from "./notifications";
import { useStore } from "./store";
import { SUPPORT_KEY } from "./support";

/**
 * Asks again for everything that shows what is unread, once something was read. That includes lists
 * and numbers that are not on screen, so that going back to them does not show the old ones first.
 * Done when what is on screen is up to date.
 */
export async function refreshUnread(qc: QueryClient): Promise<void> {
  const shows = [[UNREAD_KEY],[NOTIFICATION_KEY],[SUPPORT_KEY]];
  const onScreen = shows.map(queryKey=>qc.invalidateQueries({queryKey}));
  for (const queryKey of shows) void qc.refetchQueries({queryKey,type:"inactive"});
  await Promise.all(onScreen);
}

function useNotificationState() {
  const { user, ready } = useAuth();
  const { notificationGuestToken: guestToken, notificationTopic: topic } = useStore();
  const { lang, t } = useI18n();
  const { pathname } = useLocation();
  const qc = useQueryClient();
  const [online,setOnline] = useState(true);
  useEffect(()=>{
    const update=()=>setOnline(navigator.onLine); update();
    window.addEventListener("online",update);window.addEventListener("offline",update);
    return ()=>{window.removeEventListener("online",update);window.removeEventListener("offline",update);};
  },[]);
  const memberLoad = useServerFn(getNotifications), guestLoad = useServerFn(getGuestNotifications);
  const memberRead = useServerFn(markNotificationsRead), guestRead = useServerFn(markGuestNotificationsRead);
  const owner = ready ? (user ? `member:${user.id}` : topic ?? (guestToken ? `guest:${guestToken}` : null)) : null;
  const load = useCallback((tab: NotificationTab, cursor: Cursor | null = null, limit = 21, sync = false) => {
    const data = { tab, cursor, limit, sync };
    return inTime(user ? memberLoad({data}) : guestLoad({data:{...data,guestToken:guestToken ?? ""}}));
  }, [user, guestToken, memberLoad, guestLoad]);
  const previousOwner = useRef(owner);
  const person = user?.id ?? guestToken;
  const previousPerson = useRef(owner && person);
  const after = useRef<number | null>(null);
  const suppress = useRef(true);
  const seen = useRef(new Set<string>());
  const ring = useCallback((reason: RingReason) => {
    if (reason === "joined") {
      const state=qc.getQueryState([UNREAD_KEY,owner]);
      if (state?.fetchStatus === "fetching" || (state && Date.now()-state.dataUpdatedAt < STALE_ON_JOIN_MS)) return;
    }
    if (reason === "resumed") suppress.current = true;
    void qc.invalidateQueries({ queryKey: [UNREAD_KEY, owner] });
    void qc.invalidateQueries({ queryKey: [NOTIFICATION_KEY, owner] });
    // Enquiries share the same private signal: a reply or a read on another device rings here too.
    void qc.invalidateQueries({ queryKey: [SUPPORT_KEY] });
  }, [qc, owner]);
  const live = useLiveOrders(topic, ring);
  const summary = useQuery({queryKey:[UNREAD_KEY,owner],queryFn:()=>load("all",null,50,true),enabled:!!owner,refetchInterval:live ? false : FALLBACK_POLL_MS,refetchOnWindowFocus:true});
  useEffect(() => {
    if (previousOwner.current === owner) return;
    const old = previousOwner.current;
    previousOwner.current = owner;
    after.current = null;suppress.current = true;seen.current.clear();
    if (old) { void qc.cancelQueries({queryKey:[UNREAD_KEY,old]}); void qc.cancelQueries({queryKey:[NOTIFICATION_KEY,old]});qc.removeQueries({queryKey:[UNREAD_KEY,old]});qc.removeQueries({queryKey:[NOTIFICATION_KEY,old]});void qc.cancelQueries({queryKey:["announcement",old]});qc.removeQueries({queryKey:["announcement",old]}); }
    // Only someone else's enquiries go. A guest is known by their code, and a moment later by its hash:
    // that is still the same person, who may be reading an enquiry by then.
    if (!owner || previousPerson.current === person) return;
    if (previousPerson.current) { void qc.cancelQueries({queryKey:[SUPPORT_KEY]});qc.removeQueries({queryKey:[SUPPORT_KEY]}); }
    previousPerson.current = person;
  }, [owner,person,qc]);
  useEffect(() => {
    const resume = () => {
      if (document.visibilityState !== "visible") return;
      suppress.current = true;
      void summary.refetch();
      void qc.invalidateQueries({queryKey:[NOTIFICATION_KEY,owner]});
      void qc.invalidateQueries({queryKey:[SUPPORT_KEY]});
    };
    document.addEventListener("visibilitychange",resume);
    window.addEventListener("online",resume);
    return ()=>{document.removeEventListener("visibilitychange",resume);window.removeEventListener("online",resume);};
  }, [owner,qc,summary.refetch]);
  useEffect(() => {
    const feed = summary.data;
    if (!feed || !owner) return;
    const now = Date.parse(feed.now);
    if (after.current === null || suppress.current || document.visibilityState !== "visible") {
      after.current=now;suppress.current=false;
      for(const n of feed.items) seen.current.add(n.id);
      return;
    }
    let shown=0;
    for(const n of [...feed.items].reverse()) {
      if (!seen.current.has(n.id) && shouldToast(n,after.current,now,pathname) && shown<3) {
        const message=notificationMessage(n,lang,t);
        if(BAD_NEWS.has(n.event_type)) toast.error(message,{id:n.id});else if(n.category==="support") toast(message,{id:n.id});else toast.success(message,{id:n.id});
        shown++;
      }
      seen.current.add(n.id);
    }
    after.current=now;
    // The freshness watermark prevents replay even after dropping old ids.
    if(seen.current.size>500) seen.current=new Set(feed.items.map(n=>n.id));
  }, [summary.data,owner,lang,t,pathname]);
  useEffect(()=>{
    const feed=summary.data;
    if(!feed) return;
    const now=Date.parse(feed.now);
    const next=Math.min(feed.nextCheck?Date.parse(feed.nextCheck):Infinity,feed.expiresNext?Date.parse(feed.expiresNext):Infinity,...feed.items.map(n=>Date.parse(n.expires_at)),now+3600000);
    const timer=setTimeout(()=>{
      if(document.visibilityState!=="visible") return;
      void summary.refetch();void qc.invalidateQueries({queryKey:[NOTIFICATION_KEY,owner]});
    },Math.max(500,next-now+200));
    return ()=>clearTimeout(timer);
  },[summary.data,summary.refetch,qc,owner]);
  const read = useCallback(async(tab:NotificationTab,id:string|null,through:string)=>{
    const data={tab,id,through};
    await inTime(user ? memberRead({data}) : guestRead({data:{...data,guestToken:guestToken??""}}));
    // "Mark all as read" covers the enquiries behind the notices, so their counts are asked again too.
    await refreshUnread(qc);
  },[user,guestToken,memberRead,guestRead,qc]);
  return {owner,load,read,live,online,counts:summary.data?.counts??EMPTY_COUNTS,summary,error:summary.error};
}
type State=ReturnType<typeof useNotificationState>;
const Context=createContext<State|null>(null);
export function NotificationProvider({children}:{children:ReactNode}) { const state=useNotificationState();return <Context.Provider value={state}>{children}</Context.Provider>; }
export function useNotifications() {const state=useContext(Context);if(!state)throw new Error("Notification provider missing");return state;}
