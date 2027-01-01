import bakeryIcon from "@/assets/c-bakery.webp";
import cakeIcon from "@/assets/c-cake.webp";
import coffeeIcon from "@/assets/c-coffee.webp";
import riceIcon from "@/assets/c-rice.webp";
import snackIcon from "@/assets/c-snack.webp";
import teaIcon from "@/assets/c-tea.webp";
import basque from "@/assets/f-basque.webp";
import boba from "@/assets/f-boba.webp";
import bun from "@/assets/f-bun.webp";
import cookies from "@/assets/f-cookies.webp";
import curry from "@/assets/f-curry.webp";
import latte from "@/assets/f-latte.webp";
import macchiato from "@/assets/f-macchiato.webp";
import onigiri from "@/assets/f-onigiri.webp";
import peach from "@/assets/f-peach.webp";
import roll from "@/assets/f-roll.webp";
import shortcake from "@/assets/f-shortcake.webp";
import toast from "@/assets/f-toast.webp";

import type { Choices } from "./cart";
import type { Text } from "./i18n";

export type Choice = { id: string; name: Text; extra: number };
/** One pick per group; the first choice is the default. */
export type OptionGroup = { id: string; name: Text; choices: Choice[] };
export type Dish = {
  id: string;
  name: Text;
  desc: Text;
  price: number;
  image: string;
  options?: OptionGroup[];
};

const ICE: OptionGroup = {
  id: "ice",
  name: { en: "Ice", zh: "冰量" },
  choices: [
    { id: "normal", name: { en: "Normal ice", zh: "正常冰" }, extra: 0 },
    { id: "less", name: { en: "Less ice", zh: "少冰" }, extra: 0 },
    { id: "none", name: { en: "No ice", zh: "去冰" }, extra: 0 },
  ],
};

const SUGAR: OptionGroup = {
  id: "sugar",
  name: { en: "Sugar", zh: "甜度" },
  choices: [
    { id: "100", name: { en: "100% sugar", zh: "全糖" }, extra: 0 },
    { id: "70", name: { en: "70% sugar", zh: "七分糖" }, extra: 0 },
    { id: "50", name: { en: "50% sugar", zh: "半糖" }, extra: 0 },
    { id: "0", name: { en: "No sugar", zh: "无糖" }, extra: 0 },
  ],
};

const SHOT: OptionGroup = {
  id: "shot",
  name: { en: "Espresso", zh: "浓缩" },
  choices: [
    { id: "single", name: { en: "Single shot", zh: "单份浓缩" }, extra: 0 },
    { id: "double", name: { en: "Double shot", zh: "双份浓缩" }, extra: 4 },
  ],
};

const TOPPING: OptionGroup = {
  id: "topping",
  name: { en: "Topping", zh: "加料" },
  choices: [
    { id: "none", name: { en: "No topping", zh: "不加料" }, extra: 0 },
    { id: "boba", name: { en: "Boba pearls", zh: "加珍珠" }, extra: 3 },
  ],
};
export type Category = { id: string; name: Text; icon: string; dishes: Dish[] };

export const categories: Category[] = [
  {
    id: "bakery",
    name: { en: "Bakery", zh: "烘焙" },
    icon: bakeryIcon,
    dishes: [
      {
        id: "roll",
        name: { en: "Sea Salt Butter Roll", zh: "海盐黄油卷" },
        desc: {
          en: "Crisp outside, soft inside, baked fresh every morning.",
          zh: "外酥里软，每天早晨现烤出炉。",
        },
        price: 12,
        image: roll,
      },
      {
        id: "toast",
        name: { en: "Honey Milk Toast", zh: "蜂蜜牛奶吐司" },
        desc: {
          en: "Cloud-soft loaf with a gentle honey sweetness.",
          zh: "云朵般柔软，带一点蜂蜜的甜。",
        },
        price: 18,
        image: toast,
      },
      {
        id: "bun",
        name: { en: "Mochi Red Bean Bun", zh: "麻薯红豆包" },
        desc: {
          en: "Chewy mochi wrapped around slow-cooked red bean.",
          zh: "软糯麻薯包着慢熬红豆，一口拉丝。",
        },
        price: 15,
        image: bun,
      },
    ],
  },
  {
    id: "coffee",
    name: { en: "Coffee", zh: "咖啡" },
    icon: coffeeIcon,
    dishes: [
      {
        id: "latte",
        name: { en: "Little Bear Latte", zh: "小熊拿铁" },
        desc: {
          en: "Silky latte topped with a bear drawn in foam.",
          zh: "丝滑拿铁，奶泡上有一只小熊。",
        },
        price: 22,
        image: latte,
        options: [SUGAR, SHOT],
      },
      {
        id: "macchiato",
        name: { en: "Caramel Cloud Macchiato", zh: "焦糖云朵玛奇朵" },
        desc: {
          en: "Iced espresso, fluffy milk foam and caramel drizzle.",
          zh: "冰浓缩、绵密奶泡，再淋上焦糖。",
        },
        price: 26,
        image: macchiato,
        options: [ICE, SUGAR, SHOT],
      },
    ],
  },
  {
    id: "tea",
    name: { en: "Tea", zh: "茶饮" },
    icon: teaIcon,
    dishes: [
      {
        id: "peach",
        name: { en: "Peach Oolong", zh: "蜜桃乌龙" },
        desc: { en: "Cold-brewed oolong with fresh peach slices.", zh: "冷泡乌龙茶配新鲜蜜桃片。" },
        price: 19,
        image: peach,
        options: [ICE, SUGAR, TOPPING],
      },
      {
        id: "boba",
        name: { en: "Brown Sugar Boba Milk", zh: "黑糖珍珠牛奶" },
        desc: { en: "Warm brown sugar pearls in fresh cold milk.", zh: "现煮黑糖珍珠撞上冰鲜奶。" },
        price: 21,
        image: boba,
        options: [ICE, SUGAR],
      },
    ],
  },
  {
    id: "cake",
    name: { en: "Cakes", zh: "蛋糕" },
    icon: cakeIcon,
    dishes: [
      {
        id: "shortcake",
        name: { en: "Strawberry Shortcake", zh: "草莓奶油蛋糕" },
        desc: {
          en: "Light sponge, fresh cream and a whole strawberry.",
          zh: "轻盈蛋糕胚、鲜奶油和整颗草莓。",
        },
        price: 32,
        image: shortcake,
      },
      {
        id: "basque",
        name: { en: "Basque Cheesecake", zh: "巴斯克芝士蛋糕" },
        desc: {
          en: "Caramelised top with a creamy, melting centre.",
          zh: "焦香外皮，流心般的芝士内馅。",
        },
        price: 28,
        image: basque,
      },
    ],
  },
  {
    id: "rice",
    name: { en: "Rice", zh: "饭团米饭" },
    icon: riceIcon,
    dishes: [
      {
        id: "onigiri",
        name: { en: "Energy Onigiri Box", zh: "能量饭团盒" },
        desc: {
          en: "Six little rice balls in mixed flavours.",
          zh: "六只小饭团，多种口味混合装。",
        },
        price: 36,
        image: onigiri,
      },
      {
        id: "curry",
        name: { en: "Curry Chicken Rice", zh: "咖喱土豆鸡肉饭" },
        desc: {
          en: "Mild curry with tender chicken, potato and carrot.",
          zh: "温和咖喱，鸡肉软嫩，土豆胡萝卜入味。",
        },
        price: 28,
        image: curry,
      },
    ],
  },
  {
    id: "snack",
    name: { en: "Snacks", zh: "小零食" },
    icon: snackIcon,
    dishes: [
      {
        id: "cookies",
        name: { en: "Bear Butter Cookies", zh: "小熊黄油曲奇" },
        desc: {
          en: "A tin of crumbly bear-shaped butter cookies.",
          zh: "一罐酥松的小熊造型黄油曲奇。",
        },
        price: 24,
        image: cookies,
      },
    ],
  },
];

export const allDishes: Dish[] = categories.flatMap((c) => c.dishes);

/**
 * Every way an order has ever been placed. Takeaway is ordered and paid at the counter. Express is retired: it
 * stays only so old orders still read correctly.
 */
export const MODES = ["pickup", "delivery", "dinein", "takeaway", "express"] as const;
export type Mode = (typeof MODES)[number];

/** What "Order now" offers. Dine-in is never chosen here: it starts from a table's QR code. */
export const ONLINE_MODES = ["pickup", "delivery"] as const;
export type OnlineMode = (typeof ONLINE_MODES)[number];

/** What a new order may be. */
export const NEW_ORDER_MODES = ["pickup", "delivery", "dinein"] as const;
export type NewOrderMode = (typeof NEW_ORDER_MODES)[number];

/** The type of a saved order. */
export function toMode(value: string | undefined): Mode {
  return MODES.find((m) => m === value) ?? "pickup";
}

/** The type picked for an online order; null for anything else, so the customer is asked, never guessed for. */
export function toOnlineMode(value: string | null | undefined): OnlineMode | null {
  return ONLINE_MODES.find((m) => m === value) ?? null;
}

/**
 * When the customer wants the order. Delivery: as soon as possible, or in 15 or 30 minutes.
 * Pick-up: as soon as possible, or scheduled for a time slot (the time itself is the order's collectAt).
 */
export const WHENS = ["asap", "in15", "in30", "scheduled"] as const;
export type When = (typeof WHENS)[number];
export const DELIVERY_WHENS = ["asap", "in15", "in30"] as const;
export type DeliveryWhen = (typeof DELIVERY_WHENS)[number];
export const PICKUP_WHENS = ["asap", "scheduled"] as const;
export type PickupWhen = (typeof PICKUP_WHENS)[number];

/** How a pick-up order can be paid. For now every payment is a simulated demo transaction. */
export const PAYMENT_METHODS = ["tng", "duitnow", "fpx", "card"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
/** How an order can have been paid: also in cash, at the counter. */
export const PAID_WITH = [...PAYMENT_METHODS, "cash"] as const;
export type PaidWith = (typeof PAID_WITH)[number];

/** Names of the chosen options, in the dish's group order. */
export function choiceNames(dish: Dish, choices: Choices): Text[] {
  const names: Text[] = [];
  for (const group of dish.options ?? []) {
    const chosen = group.choices.find((c) => c.id === choices[group.id]);
    if (chosen) names.push(chosen.name);
  }
  return names;
}

/** A table number from a QR code: short, letters, digits and dashes only. Anything else is ignored. */
export function toTable(value: string | null | undefined): string | null {
  const table = value?.trim() ?? "";
  return /^[A-Za-z0-9-]{1,8}$/.test(table) ? table : null;
}

/**
 * The table named by a scanned QR code. Only this app's own table links count: a link to the menu
 * page carrying a table. Whether that table really exists is checked on the server.
 */
export function tableFromScan(text: string): string | null {
  try {
    const url = new URL(text.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.pathname.replace(/\/+$/, "") !== "/menu") return null;
    return toTable(url.searchParams.get("table"));
  } catch {
    return null;
  }
}
