import { beforeEach, describe, expect, it } from "vitest";

import { FAQ, searchFaq } from "@/lib/support-faq";
import { inspectImage } from "@/lib/support-image";
import {
  MAX_PHOTO_BYTES,
  fill,
  reopenDaysLeft,
  suggestedCategories,
  ticketActions,
  validItems,
} from "@/lib/support";
import { clearSupportRequest, supportRequestId } from "@/lib/use-support";

const DAY = 86_400_000;
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (type: string, data: number[]) => [...u32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
/** A structurally valid PNG header of the given size, with a hidden text note inside. */
const png = (width: number, height: number) =>
  new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk("IHDR", [...u32(width), ...u32(height), 8, 2, 0, 0, 0]),
    ...chunk("tEXt", [...new TextEncoder().encode("Location\0home address")]),
    ...chunk("IDAT", [1, 2, 3]),
    ...chunk("IEND", []),
  ]);

describe("issue types offered for an enquiry", () => {
  it("keeps membership issues for members only", () => {
    expect(suggestedCategories(null, false)).toEqual(["payment", "account", "technical", "other"]);
    expect(suggestedCategories(null, true)).toEqual(expect.arrayContaining(["points", "coupon", "membership"]));
  });
  it("offers only what fits the order", () => {
    const paid = { status: "done", payment: "paid" } as const;
    expect(suggestedCategories({ mode: "dinein", status: "done", payment: "offline" }, false)).toContain("bill");
    expect(suggestedCategories({ mode: "pickup", ...paid }, false)).not.toContain("bill");
    expect(suggestedCategories({ mode: "pickup", ...paid }, false)).not.toContain("not_received");
    expect(suggestedCategories({ mode: "delivery", ...paid }, false)).toContain("not_received");
    expect(suggestedCategories({ mode: "pickup", status: "awaiting_payment", payment: "pending" }, true)).toEqual([
      "payment",
      "technical",
      "other",
    ]);
    expect(suggestedCategories({ mode: "pickup", status: "cancelled", payment: "refunded" }, false)[0]).toBe("refund");
  });
  it("accepts affected items only within what was ordered", () => {
    const orders = [{ id: "o1", lines: [{ dishId: "latte", qty: 2 }] }] as unknown as Parameters<typeof validItems>[1];
    expect(validItems([{ orderId: "o1", line: 0, qty: 2 }], orders)).toBe(true);
    expect(validItems([{ orderId: "o1", line: 0, qty: 3 }], orders)).toBe(false);
    expect(validItems([{ orderId: "o1", line: 1, qty: 1 }], orders)).toBe(false);
    expect(validItems([{ orderId: "other", line: 0, qty: 1 }], orders)).toBe(false);
    expect(
      validItems(
        [
          { orderId: "o1", line: 0, qty: 1 },
          { orderId: "o1", line: 0, qty: 1 },
        ],
        orders,
      ),
    ).toBe(false);
  });
});

describe("what a customer may do with an enquiry", () => {
  const now = Date.parse("2026-12-20T00:00:00Z");
  const at = (days: number) => new Date(now + days * DAY).toISOString();
  it("allows replies and withdrawal while open", () => {
    expect(ticketActions({ status: "in_review", reopenUntil: null }, now)).toEqual({
      reply: true,
      withdraw: true,
      reopen: false,
      confirm: false,
      followUp: false,
    });
  });
  it("allows reopening a resolved enquiry inside the seven days", () => {
    const actions = ticketActions({ status: "resolved", reopenUntil: at(7) }, now);
    expect(actions).toMatchObject({ reopen: true, confirm: true, reply: false, withdraw: false, followUp: false });
    expect(reopenDaysLeft(at(7), now)).toBe(7);
    expect(reopenDaysLeft(at(0.2), now)).toBe(1);
  });
  it("offers a linked follow-up once the seven days have passed or the enquiry is closed", () => {
    expect(ticketActions({ status: "resolved", reopenUntil: at(-1) }, now)).toMatchObject({ reopen: false, followUp: true });
    expect(ticketActions({ status: "closed", reopenUntil: null }, now)).toMatchObject({
      reply: false,
      reopen: false,
      confirm: false,
      followUp: true,
    });
    expect(reopenDaysLeft(at(-1), now)).toBe(0);
    expect(reopenDaysLeft(null, now)).toBe(0);
  });
});

describe("photo checks", () => {
  it("accepts a real picture and drops its hidden notes", () => {
    const original = png(640, 480);
    const result = inspectImage(original);
    expect(result).toMatchObject({ mime: "image/png", width: 640, height: 480 });
    expect(result!.bytes.length).toBeLessThan(original.length);
    expect(new TextDecoder().decode(result!.bytes)).not.toContain("home address");
  });
  it("refuses other files whatever they are called", () => {
    expect(inspectImage(new TextEncoder().encode("GIF89a not a supported picture"))).toBeNull();
    expect(inspectImage(new TextEncoder().encode("<svg onload=alert(1)></svg>   "))).toBeNull();
    expect(inspectImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0, 0, 0, 0]))).toBeNull();
  });
  it("refuses pictures that are too big", () => {
    expect(inspectImage(png(4097, 100))).toBeNull();
    expect(inspectImage(new Uint8Array(MAX_PHOTO_BYTES + 1))).toBeNull();
  });
});

describe("resending the same enquiry", () => {
  beforeEach(() => clearSupportRequest());
  it("reuses one id for the same content until it is saved", () => {
    const first = supportRequestId("guest:a|late|where is my order");
    expect(supportRequestId("guest:a|late|where is my order")).toBe(first);
    expect(supportRequestId("guest:a|late|different words")).not.toBe(first);
    clearSupportRequest();
    expect(supportRequestId("guest:a|late|where is my order")).not.toBe(first);
  });
});

describe("help articles", () => {
  it("has every answer in English and Chinese, with working related links", () => {
    const ids = new Set(FAQ.map((a) => a.id));
    expect(ids.size).toBe(FAQ.length);
    for (const a of FAQ) {
      expect(a.q.en.trim() && a.q.zh.trim() && a.a.en.trim() && a.a.zh.trim()).toBeTruthy();
      for (const r of a.related) expect(ids.has(r)).toBe(true);
    }
  });
  it("searches in the reader's language", () => {
    expect(searchFaq("refund", "en").length).toBeGreaterThan(0);
    expect(searchFaq("退款", "zh").length).toBeGreaterThan(0);
    expect(searchFaq("zzzqqq", "en")).toHaveLength(0);
  });
  it("fills placeholders in translated sentences", () => {
    expect(fill("Enquiry {reference} saved", { reference: "TK-000001" })).toBe("Enquiry TK-000001 saved");
  });
});
