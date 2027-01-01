import { describe,expect,it } from "vitest";
import { badgeText,notificationGroup,notificationTarget,shouldToast,notificationMessage,type Notification } from "@/lib/notifications";
const now=Date.parse("2026-12-26T00:00:00+08:00");
const id="11111111-1111-4111-8111-111111111111";
const notice=(over:Partial<Notification>={}):Notification=>({id,category:"orders",event_type:"pickup_ready",payload:{orderId:id,number:"P001"},read_at:null,at:new Date(now+1000).toISOString(),expires_at:new Date(now+86400000).toISOString(),announcement:false,...over});
describe("notification customer rules",()=>{
 it("hides zero and caps unread badges at 99+",()=>{expect([0,1,99,100].map(badgeText)).toEqual(["","1","99","99+"]);});
 it("groups at Malaysia midnight",()=>{expect(notificationGroup("2026-12-25T16:00:00Z",now)).toBe("nToday");expect(notificationGroup("2026-12-25T15:59:59Z",now)).toBe("nYesterday");expect(notificationGroup("2026-12-24T15:59:59Z",now)).toBe("nEarlier");});
 it("never replays historical or read alerts",()=>{expect(shouldToast(notice({at:new Date(now-1000).toISOString()}),now,now+2000,"/")).toBe(false);expect(shouldToast(notice({read_at:new Date(now).toISOString()}),now,now+2000,"/")).toBe(false);});
 it("drops outdated reconnect toasts",()=>{expect(shouldToast(notice(),now,now+120000,"/")).toBe(false);});
 it("suppresses redundant toasts on all relevant detail screens",()=>{for(const p of ["pickup","delivery","order"])expect(shouldToast(notice(),now,now+2000,`/${p}/${id}`)).toBe(false);expect(shouldToast(notice(),now,now+2000,"/")).toBe(true);});
 it("tells of a takeaway or delivery that is ready by the number it is called by, and leads to it",()=>{
  const says=(n:Notification)=>notificationMessage(n,"en",(key)=>key==="nTakeawayReady"||key==="nDeliveryReady"?`${key} {number}`:"wrong");
  const takeaway=notice({event_type:"takeaway_ready",payload:{orderId:id,number:"T012"}}),delivery=notice({event_type:"delivery_ready",payload:{orderId:id,number:"260615-0048"}});
  expect([takeaway,delivery].map(says)).toEqual(["nTakeawayReady T012","nDeliveryReady 260615-0048"]);
  expect([takeaway,delivery].map((n)=>notificationTarget(n,null))).toEqual([{to:"/order/$orderId",orderId:id},{to:"/delivery/$orderId",orderId:id}]);
  expect([takeaway,delivery].map((n)=>shouldToast(n,now,now+2000,"/"))).toEqual([true,true]);
 });
 it("announces a fresh delivery failure",()=>{expect(shouldToast(notice({event_type:"delivery_failed"}),now,now+2000,"/")).toBe(true);});
 it("routes only the current personal dining visit to My Bill",()=>{const n=notice({event_type:"dinein_ready",payload:{orderId:id,sessionId:id}});expect(notificationTarget(n,id)).toEqual({to:"/bill"});expect(notificationTarget(n,null)).toEqual({to:"/order/$orderId",orderId:id});});
 it("keeps refunds on history and live updates on tracking",()=>{expect(notificationTarget(notice({event_type:"order_refunded"}),null)).toEqual({to:"/order/$orderId",orderId:id});expect(notificationTarget(notice({event_type:"delivery_failed"}),null)).toEqual({to:"/delivery/$orderId",orderId:id});});
 it("says what staff gave back, to the sen, and leads to that order",()=>{const n=notice({event_type:"refund_done",payload:{orderId:id,number:"260615-0007",amount:"17.75",couponRestored:false}});expect(notificationMessage(n,"en",(key)=>key==="nRefundDone"?"RM {amount} #{number}":key)).toBe("RM 17.75 #260615-0007");expect(notificationTarget(n,null)).toEqual({to:"/order/$orderId",orderId:id});});
 it("falls back for an invalid order id rather than generating an unsafe link",()=>{expect(notificationTarget(notice({payload:{orderId:"https://bad.example"}}),null)).toEqual({to:"/orders"});});
 it("uses the chosen language for structured names and demo titles",()=>{expect(notificationMessage(notice({event_type:"reward_redeemed",payload:{name:{en:"Voucher",zh:"优惠券"},points:160}}),"zh",()=>"{name} {points}")).toBe("优惠券 160");expect(notificationMessage(notice({announcement:true,payload:{title:{en:"Demo",zh:"示范"}}}),"zh",()=>"unused")).toBe("示范");});

});
