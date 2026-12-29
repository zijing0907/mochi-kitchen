import { fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderErrorPage } from "@/lib/error-page";
import { I18nProvider, useI18n, type Key, type Lang } from "@/lib/i18n";
import dictionaries from "@/lib/i18n.tsx?raw";
import { FALLBACK_POLL_MS } from "@/lib/live-orders";
import { notificationMessage, type Notification } from "@/lib/notifications";
import { SLOT_MINUTES } from "@/lib/pickup";
import { FAQ, faqById } from "@/lib/support-faq";

import {
  detailOf,
  fake,
  makeAccount,
  makeTicket,
  MEMBER,
  open,
  rememberAddress,
  rememberBranch,
  signedInAs,
  tap,
  TICKET,
} from "./app";
import { makeOrder } from "./order-fixture";

/** The app's own words, in one language. */
const wordsIn = (lang: Lang) => {
  window.localStorage.setItem("mochi-lang", lang);
  return renderHook(useI18n, { wrapper: I18nProvider }).result.current;
};
const en = () => wordsIn("en");
const zh = () => wordsIn("zh");
const KEYS = [
  ...dictionaries.slice(0, dictionaries.indexOf("export type Key")).matchAll(/^ {2}(\w+):/gm),
].map((found) => found[1] as Key);

describe("a count in a sentence", () => {
  it.each<[Key, string, string]>([
    ["itemsCount", "1 item", "5 items"],
    ["roundsCount", "1 round", "5 rounds"],
    ["pointsUnit", "1 pt", "5 pts"],
    ["pendingPoints", "+1 point once you've paid", "+5 points once you've paid"],
    ["pointsAfterPickup", "+1 point after you collect", "+5 points after you collect"],
    [
      "pointsPendingPickup",
      "+1 point pending. It's yours once you collect.",
      "+5 points pending. They're yours once you collect.",
    ],
    ["pointsEarned", "+1 point earned", "+5 points earned"],
    ["pointsAfterDelivery", "+1 point after delivery", "+5 points after delivery"],
    [
      "pointsPendingDelivery",
      "1 point pending · added after delivery",
      "5 points pending · added after delivery",
    ],
    [
      "pointsPendingDine",
      "1 point pending until you pay at the counter.",
      "5 points pending until you pay at the counter.",
    ],
    [
      "pointsFromOrder",
      "You earned 1 point from this order!",
      "You earned 5 points from this order!",
    ],
    [
      "pointsReversed",
      "1 point was reversed following the refund.",
      "5 points were reversed following the refund.",
    ],
    [
      "redemptionNote",
      "Points are exchanged for a voucher, valid for 1 day. No cash value.",
      "Points are exchanged for a voucher, valid for 5 days. No cash value.",
    ],
    ["monthlyLimit", "Up to 1 redemption per month", "Up to 5 redemptions per month"],
    [
      "supResolvedNote",
      "Marked resolved. If the issue isn't settled, you can reopen it within 1 day.",
      "Marked resolved. If the issue isn't settled, you can reopen it within 5 days.",
    ],
  ])("has the word that goes with it: %s", (key, one, many) => {
    const { tn } = en();
    expect([tn(key, 1), tn(key, 5)]).toEqual([one, many]);
    // Nothing is one of nothing, and a count can come as text.
    expect(tn(key, 0)).toBe(many.replace("5", "0"));
    expect(tn(key, "1")).toBe(one);
  });

  it.each([
    ["points_awarded", "You received 1 point.", "You received 5 points."],
    ["points_reversed", "1 point was reversed", "5 points were reversed"],
    ["points_expiring", "You have 1 point expiring soon.", "You have 5 points expiring soon."],
    ["reward_redeemed", "redeemed Free Latte for 1 point.", "redeemed Free Latte for 5 points."],
  ])("has the word that goes with it in a notification: %s", (event_type, one, many) => {
    const { t } = en();
    const says = (points: number) =>
      notificationMessage(
        {
          event_type,
          announcement: false,
          payload: { points, name: { en: "Free Latte", zh: "免费拿铁" } },
        } as unknown as Notification,
        "en",
        t,
      );
    expect(says(1)).toContain(one);
    expect(says(5)).toContain(many);
  });

  it("never shows how that is written down", () => {
    for (const { tn, t } of [en(), zh()]) {
      for (const key of KEYS) {
        for (const n of [0, 1, 2, "3–5"]) expect(tn(key, n)).not.toMatch(/[|]|\bNaN\b|\(s\)/);
        // A text that is shown without a count must not need one to be readable.
        if (!t(key).includes("{")) expect(t(key)).not.toContain("|");
      }
    }
  });
});

describe("the two languages", () => {
  const blanks = (text: string) =>
    [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((found) => found[1]))].sort();

  it("have every text, with the same blanks to fill in", () => {
    const [english, chinese] = [en(), zh()];
    expect(KEYS.length).toBeGreaterThan(800);
    for (const key of KEYS) {
      expect(english.t(key).trim(), key).not.toBe("");
      expect(chinese.t(key).trim(), key).not.toBe("");
      expect(blanks(chinese.t(key)), key).toEqual(blanks(english.t(key)));
    }
  });

  it("speak to the customer in one polite way in Chinese", () => {
    const { t } = zh();
    expect(KEYS.filter((key) => t(key).includes("你"))).toEqual([]);
    expect(FAQ.filter((a) => /你/.test(a.q.zh + a.a.zh)).map((a) => a.id)).toEqual([]);
  });
});

describe("a delivery in words", () => {
  const checkOut = async (path: string) => {
    window.localStorage.setItem("mochi-lang", "zh");
    await open(path);
    for (let i = 0; i < 3; i++) tap("加一份 蜂蜜牛奶吐司");
    fireEvent.click(screen.getByTestId("checkout-button"));
    return screen.findByRole("dialog");
  };

  it("is brought to the customer, not collected, in the Chinese checkout", async () => {
    rememberAddress();
    const sheet = await checkOut("/menu?mode=delivery");
    expect(within(sheet).getByTestId("checkout-eta")).toHaveTextContent("尽快送达");
    expect(sheet).not.toHaveTextContent("取餐");
  });

  it("does not change what a pick-up says", async () => {
    rememberBranch();
    expect(await checkOut("/menu?mode=pickup")).toHaveTextContent("尽快取餐");
  });

  const ORDER = "33333333-3333-4333-8333-333333333333";
  it.each([
    ["en", "delivery", "Recipient", "Customer"],
    ["zh", "delivery", "收件人", "取餐人"],
    ["en", "pickup", "Customer", "Recipient"],
    ["zh", "pickup", "取餐人", "收件人"],
  ] as const)("names who it is for in the order (%s, %s)", async (lang, mode, says, never) => {
    window.localStorage.setItem("mochi-lang", lang);
    signedInAs(MEMBER, makeAccount());
    fake.details.set(
      ORDER,
      detailOf(
        makeOrder({
          id: ORDER,
          mode,
          tableNo: null,
          sessionId: null,
          status: "done",
          payment: "paid",
          customerName: "Mei Tan",
          customerPhone: "+60123456789",
        }),
      ),
    );
    await open(`/order/${ORDER}`);
    expect(await screen.findByText(says)).toBeVisible();
    expect(screen.queryByText(never)).toBeNull();
  });

  it("says that the rider has arrived, not that it is over, when they are at the door", () => {
    expect(en().t("alertArrived")).toContain("arrived");
    expect(zh().t("alertArrived")).toContain("到达");
    expect(zh().t("alertArrived")).not.toContain("送达");
  });
});

describe("the error pages", () => {
  const LANGUAGES = [
    {
      lang: "en",
      home: "Go home",
      again: "Try again",
      missing: ["Page not found", "The page you're looking for doesn't exist or has moved."],
      broken: [
        "This page didn't load",
        "Something went wrong on our side. Try again, or go back home.",
      ],
    },
    {
      lang: "zh",
      home: "返回首页",
      again: "重试",
      missing: ["找不到此页面", "您要找的页面不存在或已移动。"],
      broken: ["页面无法加载", "我们这边出了点问题。请重试，或返回首页。"],
    },
  ] as const;

  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

  it.each(LANGUAGES)("says that a page does not exist ($lang)", async ({ lang, home, missing }) => {
    window.localStorage.setItem("mochi-lang", lang);
    const app = await open("/no-such-page");
    for (const text of missing) expect(await screen.findByText(text)).toBeVisible();
    fireEvent.click(screen.getByRole("link", { name: home }));
    await waitFor(() => expect(screen.queryByText(missing[0])).toBeNull());
    expect(app.url()).toBe("/");
  });

  it.each(LANGUAGES)("says that a page broke down ($lang)", async (words) => {
    window.localStorage.setItem("mochi-lang", words.lang);
    // An answer no page can do anything with, so drawing this one goes wrong.
    fake.ticket = { ...makeTicket(), ticket: null };
    await open(`/support/${TICKET}`);
    for (const text of words.broken) expect(await screen.findByText(text)).toBeVisible();
    expect(screen.getByRole("button", { name: words.again })).toBeVisible();
    expect(screen.getByRole("link", { name: words.home })).toHaveAttribute("href", "/");
  });

  describe("sent by the server when the app itself could not start", () => {
    const page = document.documentElement;
    const before = page.innerHTML;
    /** Loads the page the way a browser does: first its words, then its own small script. */
    const load = () => {
      const sent = new DOMParser().parseFromString(renderErrorPage(), "text/html");
      page.innerHTML = sent.documentElement.innerHTML;
      page.lang = sent.documentElement.lang;
      for (const script of page.querySelectorAll("script")) new Function(script.textContent)();
      return within(document.body);
    };
    afterEach(() => {
      page.innerHTML = before;
      page.removeAttribute("class");
      page.removeAttribute("lang");
    });

    it.each(LANGUAGES)("has the app's own words, in one language ($lang)", (words) => {
      const other = LANGUAGES.find(({ lang }) => lang !== words.lang) ?? LANGUAGES[0];
      window.localStorage.setItem("mochi-lang", words.lang);
      const shown = load();
      for (const text of words.broken) expect(shown.getByText(text)).toBeVisible();
      for (const text of other.broken) expect(shown.getByText(text)).not.toBeVisible();
      expect(shown.getByRole("button")).toHaveTextContent(words.again);
      expect(shown.getByRole("link")).toHaveTextContent(words.home);
      expect(document.title).toBe(words.broken[0]);
      expect(page.lang).toBe(words.lang === "zh" ? "zh-CN" : "en");
    });

    it("is in English when no language was chosen, or when that cannot be read", () => {
      expect(load().getByRole("heading")).toHaveTextContent("This page didn't load");
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("Storage is blocked");
      });
      expect(load().getByRole("heading")).toHaveTextContent("This page didn't load");
    });
  });
});

describe("the help articles", () => {
  const article = (id: string) => {
    const found = faqById(id);
    if (!found) throw new Error(`No article ${id}`);
    return { en: `${found.q.en} ${found.a.en}`, zh: `${found.q.zh} ${found.a.zh}` };
  };

  // A customer looks for these words on the screen, so they must be the ones that are there.
  it.each<[string, Key[]]>([
    ["dinein-how", ["tabHome", "scanToOrder", "tabBill"]],
    ["dinein-leave", ["leaveTable"]],
    ["pickup-time", ["whenAsap"]],
    ["delivery-track", ["simulatedTracking"]],
    ["refund-how", ["supMine"]],
    ["receipt", ["tabOrders", "viewReceipt", "demoReceipt"]],
    ["coupon-one", ["myCoupons"]],
    ["tiers", ["membershipTitle"]],
    ["birthday", ["personalInfo", "myCoupons"]],
    ["erase-data", ["tabMe", "erasePersonalData"]],
    ["language", ["tabMe", "switchLanguage"]],
  ])("name things the way the app does: %s", (id, labels) => {
    const says = article(id);
    for (const label of labels) {
      expect(says.en.toLowerCase()).toContain(en().t(label).toLowerCase());
      expect(says.zh).toContain(zh().t(label));
    }
  });

  it("use one word for what is only a demo", () => {
    for (const { id, q, a } of FAQ) expect(q.zh + a.zh, id).not.toContain("示范");
    for (const key of ["demoReceipt", "simulatedTracking"] as const) {
      expect(zh().t(key)).toContain("演示");
    }
  });

  it("give the numbers the app works with", () => {
    expect(article("pickup-time").en).toContain(`${SLOT_MINUTES}-minute slot`);
    expect(article("pickup-time").zh).toContain(`${SLOT_MINUTES} 分钟`);
    expect(article("live-updates").en).toContain(`every ${FALLBACK_POLL_MS / 1000} seconds`);
    expect(article("live-updates").zh).toContain(`每 ${FALLBACK_POLL_MS / 1000} 秒`);
  });

  // The rules in the database, which these once had wrong.
  it.each([
    ["birthday", "start at the Honey Bear tier", "从“蜂蜜熊”等级开始"],
    ["birthday", "Little Bear members do not receive one yet", "“小熊”等级暂时没有生日券"],
    ["birthday", "it cannot be changed there once saved", "保存后无法自行修改"],
    ["tiers", "completed, paid orders", "已完成并付款的订单"],
    ["tiers", "Little Bear never expires", "“小熊”等级不会到期"],
    ["tiers", "renewed or moves down one tier", "续期或下降一级"],
    ["receipt", "once the bill is paid at the counter", "在柜台结清账单后"],
    ["guest-member", "can only open their orders and enquiries on this device", "只能在本设备查看"],
    [
      "erase-data",
      "Your points and unused coupons are lost too",
      "积分和未使用的优惠券也会一并失效",
    ],
    ["erase-data", "notifications and your sign-in", "通知以及登录账户"],
    ["erase-data", "without your name, phone or address", "不含您的姓名、电话或地址"],
    [
      "erase-data",
      "For up to 12 months we keep a scrambled code of your email",
      "加密代码，最多 12 个月",
    ],
    ["language", "Signed-in members can also use", "已登录的会员也可"],
  ])("tell the real rule: %s, %s", (id, english, chinese) => {
    expect(article(id).en).toContain(english);
    expect(article(id).zh).toContain(chinese);
  });

  it("do not send anyone to a page that is not there", () => {
    // "Manage account" with a delete button was never in the app.
    expect(article("erase-data").en).not.toMatch(/manage account/i);
    expect(article("erase-data").zh).not.toContain("管理账户");
  });
});
