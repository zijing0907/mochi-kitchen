import type { Key, Lang, Text } from "./i18n";

export const FAQ_CATEGORIES = ["ordering", "payments", "membership", "account", "technical"] as const;
export type FaqCategory = (typeof FAQ_CATEGORIES)[number];
export const FAQ_CATEGORY_KEYS: Record<FaqCategory, Key> = {
  ordering: "helpCatOrdering",
  payments: "helpCatPayments",
  membership: "helpCatMembership",
  account: "helpCatAccount",
  technical: "helpCatTechnical",
};
export type FaqSub = "dinein" | "pickup" | "delivery";
export const FAQ_SUB_KEYS: Record<FaqSub, Key> = {
  dinein: "helpSubDinein",
  pickup: "helpSubPickup",
  delivery: "helpSubDelivery",
};
type FaqLink = "/orders" | "/membership" | "/points" | "/coupons" | "/profile" | "/stores" | "/notifications";
export type FaqArticle = {
  /** Stable: links and a later move into the database rely on it. */
  id: string;
  category: FaqCategory;
  sub?: FaqSub;
  q: Text;
  a: Text;
  related: string[];
  link?: { to: FaqLink; label: Key };
};

/**
 * The Help Centre's answers. Each one states a rule the app really applies; when a rule changes,
 * change its answer here in both languages.
 */
export const FAQ: readonly FaqArticle[] = [
  {
    id: "dinein-how",
    category: "ordering",
    sub: "dinein",
    q: { en: "How do I order at my table?", zh: "如何在餐桌点餐？" },
    a: {
      en: "Scan the QR code on your table (Home → Scan to Order). The menu opens for that table and you can send as many rounds as you like. Every round goes on your personal bill under My bill, which you pay at the counter.",
      zh: "扫描餐桌上的二维码（首页 → 扫码点单）。菜单会为该餐桌打开，您可以分多次下单。每一轮都会记入“我的账单”中的个人账单，并在柜台付款。",
    },
    related: ["dinein-leave", "dinein-private"],
  },
  {
    id: "dinein-leave",
    category: "ordering",
    sub: "dinein",
    q: { en: "What happens when I tap Leave table?", zh: "点击“离开桌台”会怎样？" },
    a: {
      en: "It only takes this device off the table. It does not cancel anything you ordered and it does not pay your bill — the bill still needs to be paid at the counter.",
      zh: "这只会让本设备退出该餐桌，不会取消已点的餐点，也不会结清账单——账单仍需在柜台付款。",
    },
    related: ["dinein-how", "pay-expiry"],
  },
  {
    id: "dinein-private",
    category: "ordering",
    sub: "dinein",
    q: { en: "Can other people at my table see my orders?", zh: "同桌的人能看到我的订单吗？" },
    a: {
      en: "No. Each person has a personal bill. You only see what you ordered from your own device, and one coupon can be used per dining visit.",
      zh: "不能。每位顾客都有自己的个人账单，您只能看到自己设备上点的餐。每次堂食可使用一张优惠券。",
    },
    related: ["dinein-how", "coupon-one"],
  },
  {
    id: "pickup-time",
    category: "ordering",
    sub: "pickup",
    q: { en: "When can I collect a Pickup order?", zh: "自取订单什么时候可以取？" },
    a: {
      en: "Choose ASAP, or a 15-minute slot today or tomorrow within the branch's opening hours. After payment you get a pickup number, and the order page tells you when it is ready.",
      zh: "可选择“尽快取餐”，或在门店营业时间内选择今天或明天的 15 分钟时段。付款后会获得取餐号，订单页面会显示何时可取。",
    },
    related: ["pickup-cancel", "points-when"],
    link: { to: "/stores", label: "favouriteStores" },
  },
  {
    id: "pickup-cancel",
    category: "ordering",
    sub: "pickup",
    q: { en: "Can I cancel a Pickup or Delivery order?", zh: "可以取消自取或配送订单吗？" },
    a: {
      en: "Yes, from the order page, until the kitchen starts preparing it. A paid order is then refunded in full as a demo refund and the coupon you used comes back. Once preparation has started, cancelling in the app is closed — send an enquiry if something is wrong.",
      zh: "可以。在厨房开始制作前，可在订单页面取消。已付款订单会以演示退款方式全额退回，所用优惠券也会恢复。开始制作后无法在应用内取消——如有问题请提交咨询。",
    },
    related: ["refund-how", "pay-expiry"],
    link: { to: "/orders", label: "viewOrders" },
  },
  {
    id: "delivery-fee",
    category: "ordering",
    sub: "delivery",
    q: { en: "How are the delivery fee and area decided?", zh: "配送费和配送范围如何确定？" },
    a: {
      en: "You choose your address first. The nearest open branch within range is picked automatically, and the fee depends on the distance. The fee, the minimum order and any free-delivery amount are shown before you pay.",
      zh: "请先选择地址。系统会自动选择范围内最近的营业门店，配送费按距离计算。配送费、起送金额及免配送费门槛会在付款前显示。",
    },
    related: ["delivery-track", "pickup-cancel"],
  },
  {
    id: "delivery-track",
    category: "ordering",
    sub: "delivery",
    q: { en: "Is the rider tracking real?", zh: "骑手追踪是真实的吗？" },
    a: {
      en: "Not yet. Delivery tracking is a simulation and is labelled “Simulated tracking · Demo”: the rider, the route and the timing are examples.",
      zh: "暂时不是。配送追踪为模拟功能，并标有“模拟追踪 · 演示”：骑手、路线和时间均为示例。",
    },
    related: ["delivery-fee", "pay-demo"],
  },
  {
    id: "pay-demo",
    category: "payments",
    q: { en: "Is my payment real?", zh: "付款是真实的吗？" },
    a: {
      en: "No. Online payment in this app is a demo: Touch 'n Go, DuitNow QR, FPX and card are simulated and no money is taken. Dine-in bills are paid at the counter.",
      zh: "不是。本应用的线上付款为演示功能：Touch 'n Go、DuitNow QR、FPX 和银行卡均为模拟，不会实际扣款。堂食账单在柜台付款。",
    },
    related: ["refund-how", "pay-expiry"],
  },
  {
    id: "pay-expiry",
    category: "payments",
    q: { en: "Why was my unpaid order cancelled?", zh: "为什么未付款的订单被取消了？" },
    a: {
      en: "A Pickup or Delivery order that is not paid within the time shown on it is cancelled automatically, and a coupon chosen for it stays available. This does not apply to Dine-in, which is paid at the counter.",
      zh: "自取或配送订单若未在订单显示的时限内付款，会自动取消，所选优惠券仍可使用。此规则不适用于在柜台付款的堂食。",
    },
    related: ["pay-demo", "pickup-cancel"],
  },
  {
    id: "refund-how",
    category: "payments",
    q: { en: "How do refunds work?", zh: "退款如何处理？" },
    a: {
      en: "When you cancel an eligible paid order in the app, a demo refund is recorded straight away and shown on the order. Sending an enquiry is not a refund: our team reviews it and replies in My Enquiries.",
      zh: "在应用内取消符合条件的已付款订单时，系统会立即记录演示退款并显示在订单中。提交咨询并不等于退款：团队会审核并在“我的咨询”中回复。",
    },
    related: ["pickup-cancel", "receipt"],
  },
  {
    id: "receipt",
    category: "payments",
    q: { en: "Where is my receipt?", zh: "在哪里查看收据？" },
    a: {
      en: "Open the order from Orders and choose View receipt. Paid or refunded online orders have a demo receipt, because online payment is a demo. A dining visit has its receipt once the bill is paid at the counter. Both can be printed or saved as PDF.",
      zh: "在“订单”中打开订单并选择“查看收据”。由于线上付款为演示功能，已付款或已退款的线上订单提供演示收据；堂食在柜台结清账单后可查看收据。两者均可打印或保存为 PDF。",
    },
    related: ["refund-how"],
    link: { to: "/orders", label: "viewOrders" },
  },
  {
    id: "points-when",
    category: "membership",
    q: { en: "When do my points become available?", zh: "积分什么时候到账？" },
    a: {
      en: "Points wait as pending until the order is finished: after you collect a Pickup order, after a Delivery order is delivered, and after a Dine-in bill is paid at the counter. Points expire 12 months after they are earned.",
      zh: "订单完成前积分为待入账：自取订单取餐后、配送订单送达后、堂食账单在柜台付款后入账。积分自获得起 12 个月后到期。",
    },
    related: ["tiers", "coupon-one"],
    link: { to: "/points", label: "pointsHistory" },
  },
  {
    id: "coupon-one",
    category: "membership",
    q: { en: "Can I use more than one coupon?", zh: "可以用多张优惠券吗？" },
    a: {
      en: "One coupon per order, and one per dining visit. If a paid order is cancelled before preparation, the coupon is returned to My Coupons.",
      zh: "每个订单及每次堂食可使用一张优惠券。若已付款订单在制作前取消，优惠券会退回“我的优惠券”。",
    },
    related: ["points-when", "birthday"],
    link: { to: "/coupons", label: "myCoupons" },
  },
  {
    id: "tiers",
    category: "membership",
    q: { en: "How do the bear membership tiers work?", zh: "小熊会员等级如何运作？" },
    a: {
      en: "There are four bear tiers. You move up when your spending on completed, paid orders over the last 12 months reaches the next tier. Little Bear never expires. The higher tiers last 12 months; then your spending decides whether yours is renewed or moves down one tier. Redeeming points never lowers your tier. Your progress and renewal date are in the Membership centre.",
      zh: "共有四个小熊等级。过去 12 个月内已完成并付款的订单消费达到下一等级门槛即可升级。“小熊”等级不会到期；更高等级的有效期为 12 个月，届时按您的消费续期或下降一级。兑换积分不会降低等级。进度和续期日期可在会员中心查看。",
    },
    related: ["points-when", "birthday"],
    link: { to: "/membership", label: "membershipCard" },
  },
  {
    id: "birthday",
    category: "membership",
    q: { en: "How do I get my birthday reward?", zh: "如何获得生日奖励？" },
    a: {
      en: "Birthday vouchers start at the Honey Bear tier: one a year, and a better one in each higher tier. Little Bear members do not receive one yet. Add your date of birth in Personal info — it cannot be changed there once saved. The voucher appears in My Coupons in your birthday month and is valid until that month ends.",
      zh: "生日券从“蜂蜜熊”等级开始提供，每年一张，等级越高礼遇越好；“小熊”等级暂时没有生日券。请在“个人信息”中填写出生日期，保存后无法自行修改。生日券会在您的生日月份显示在“我的优惠券”，有效期至当月底。",
    },
    related: ["tiers", "coupon-one"],
    link: { to: "/profile", label: "personalInfo" },
  },
  {
    id: "guest-member",
    category: "account",
    q: { en: "Do I need an account to order?", zh: "点餐需要注册账户吗？" },
    a: {
      en: "No. Guests can order too, but they can only open their orders and enquiries on this device — clearing the browser's data removes access to them. Members earn points and see their history on any device. If you sign in before paying your bill at the table, you can link that bill to your account.",
      zh: "不需要。访客也可以点餐，但只能在本设备查看自己的订单和咨询——清除浏览器数据后将无法再打开。会员可赚取积分，并在任何设备查看记录。若在桌台账单付款前登录，可将该账单关联到您的账号。",
    },
    related: ["erase-data", "points-when"],
  },
  {
    id: "erase-data",
    category: "account",
    q: { en: "How do I delete my account or personal data?", zh: "如何删除账户或个人资料？" },
    a: {
      en: "Me → Delete my account and data removes your profile, saved addresses, enquiries with their photos, notifications and your sign-in. Your points and unused coupons are lost too. What was ordered and for how much stays in the café's records, without your name, phone or address. Finish open orders and settle unpaid bills first; you will be asked to confirm it's you. For up to 12 months we keep a scrambled code of your email, only so the welcome gift is given once.",
      zh: "“我的 → 删除账户和个人资料”会移除个人资料、已保存的地址、咨询记录及照片、通知以及登录账户，积分和未使用的优惠券也会一并失效。门店会保留点了什么和金额作记录，但不含您的姓名、电话或地址。请先完成进行中的订单并结清账单；删除前需确认是您本人。我们会保留一串由您的邮箱生成的加密代码，最多 12 个月，仅用于确保新人礼只送一次。",
    },
    related: ["guest-member"],
    link: { to: "/profile", label: "personalInfo" },
  },
  {
    id: "live-updates",
    category: "technical",
    q: { en: "My order status isn't updating", zh: "订单状态没有更新" },
    a: {
      en: "Statuses update live. If the live connection drops, the app checks again every 20 seconds and reconnects by itself. Check your internet connection, or reopen the page.",
      zh: "订单状态会实时更新。若实时连接中断，应用会每 20 秒检查一次并自动重新连接。请检查网络连接，或重新打开页面。",
    },
    related: ["scan-problem"],
    link: { to: "/notifications", label: "notifications" },
  },
  {
    id: "scan-problem",
    category: "technical",
    q: { en: "I can't scan the table QR code", zh: "无法扫描餐桌二维码" },
    a: {
      en: "Allow camera access when your browser asks, and hold the phone steady over the code. You can also scan the code with your phone's own camera app, which opens the menu for that table.",
      zh: "请在浏览器询问时允许使用相机，并将手机稳定对准二维码。也可以使用手机自带的相机扫描，会直接打开该餐桌的菜单。",
    },
    related: ["dinein-how", "live-updates"],
  },
  {
    id: "language",
    category: "technical",
    q: { en: "How do I change the language?", zh: "如何切换语言？" },
    a: {
      en: "Use the EN | 中 switch at the top right of any page. Signed-in members can also use Me → Switch language.",
      zh: "使用任意页面右上角的 EN | 中 切换。已登录的会员也可前往“我的 → 切换语言”。",
    },
    related: ["live-updates"],
  },
];

/** Shown first on the Help Centre: an editorial pick, not a usage ranking. */
export const FAQ_SUGGESTED = ["points-when", "pay-demo", "pickup-cancel", "dinein-leave"] as const;

export const faqById = (id: string | undefined) => FAQ.find((a) => a.id === id);

/**
 * Articles matching every typed word, in either language; matches in the question come first.
 * Text without spaces (Chinese) is matched as written.
 */
export function searchFaq(query: string, lang: Lang, articles: readonly FaqArticle[] = FAQ): FaqArticle[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  if (words.length === 0) return [];
  const other: Lang = lang === "en" ? "zh" : "en";
  const scored = articles.flatMap((a) => {
    const title = `${a.q[lang]} ${a.q[other]}`.toLowerCase();
    const all = `${title} ${a.a[lang]} ${a.a[other]}`.toLowerCase();
    if (!words.every((w) => all.includes(w))) return [];
    return [{ a, score: words.filter((w) => title.includes(w)).length }];
  });
  return scored.sort((x, y) => y.score - x.score).map((s) => s.a);
}
