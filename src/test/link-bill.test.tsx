import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FALLBACK_POLL_MS } from "@/lib/live-orders";
import { ANSWER_MS } from "@/lib/load";
import type { GuestBill, Order } from "@/lib/order-types";

import {
  fake,
  goTo,
  holdTheClock,
  makeAccount,
  MEMBER,
  open,
  OTHER_MEMBER,
  pass,
  sessionBecomes,
  settle,
  signedInAs,
  sitAt,
  tap,
} from "./app";
import { makeOrder } from "./order-fixture";

const BILL = "44444444-4444-4444-8444-444444444444";
const OWN = "55555555-5555-4555-8555-555555555555";
const round = (id: string, total: number, over: Partial<Order> = {}): Order =>
  makeOrder({
    id,
    orderNo: `260615-${id}`,
    sessionId: BILL,
    subtotal: total,
    total,
    lines: [
      {
        key: "latte",
        dishId: "latte",
        choices: {},
        qty: 1,
        unitPrice: total,
        name: { en: `Latte ${id}`, zh: `拿铁 ${id}` },
      },
    ],
    pointsPending: false,
    ...over,
  });
const billOf = (rounds: Order[], id = BILL, table = "A01"): GuestBill => ({
  id,
  table,
  tableNo: table,
  paid: false,
  accessExpiresAt: Date.now() + 60 * 60_000,
  couponUsed: false,
  rounds,
});
/** What the server does: the bill leaves the guest's code and joins the member's account. */
const moves = async () => {
  const [bill] = fake.guestBills as GuestBill[];
  const orders = (bill?.rounds ?? []).map((o) => ({
    ...o,
    pointsEarned: o.total,
    pointsPending: true,
  }));
  fake.accounts.set(MEMBER, makeAccount({ orders, bills: bill ? [bill] : [] }));
  fake.guestBills = [];
  fake.guest = { orders: [], bills: [] };
  return { ok: true };
};
const guestCode = () => window.localStorage.getItem("mochi-guest");
const question = () => screen.queryByRole("dialog", { name: "Link this bill to your account?" });
const asked = () => screen.findByRole("dialog", { name: "Link this bill to your account?" });
const gone = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const totals = () => screen.queryAllByTestId("bill-total").map((el) => el.textContent);
const signOut = async () => {
  goTo("Me");
  fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
  await settle();
};

describe("a bill ordered at the table before signing in", () => {
  beforeEach(() => {
    const bill = billOf([round("0001", 30), round("0002", 45)]);
    fake.guestBills = [bill];
    fake.guest = { orders: bill.rounds, bills: [bill] };
    fake.linkBill.mockImplementation(moves);
    sitAt("A01", 60);
  });

  it("is offered to the account with its table and total, and moves only after a yes", async () => {
    await open("/bill");
    expect(totals()).toEqual(["75.00"]);
    expect(question()).toBeNull();
    await sessionBecomes(MEMBER);

    const sheet = await asked();
    expect(sheet.textContent).toContain("Table A01");
    expect(within(sheet).getByTestId("link-total").textContent).toBe("RM 75.00");
    expect(sheet.textContent).not.toContain("become one");
    expect(fake.linkBill).not.toHaveBeenCalled();

    fireEvent.click(within(sheet).getByRole("button", { name: "Link bill" }));
    await gone();
    expect(fake.linkBill.mock.calls).toEqual([
      [{ data: { billId: BILL, guestToken: guestCode() } }],
    ]);
    expect(await screen.findByText("The bill is now in your account.")).toBeTruthy();
    expect(screen.getAllByTestId("bill-round")).toHaveLength(2);
    expect(totals()).toEqual(["75.00"]);
    expect(screen.getByTestId("bill-pending-points").textContent).toContain("+75 points");
    expect(screen.queryByTestId("guest-bill")).toBeNull();

    await open("/bill");
    expect(question()).toBeNull();
  });

  it("is sent once, however often the button is tapped", async () => {
    let answer: (result: unknown) => void = () => undefined;
    fake.linkBill.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    signedInAs(MEMBER, makeAccount());
    await open("/bill");
    const sheet = await asked();
    const button = within(sheet).getByRole("button", { name: "Link bill" });
    fireEvent.click(button);
    fireEvent.click(button);
    const busy = await within(sheet).findByRole<HTMLButtonElement>("button", { name: "Linking…" });
    expect(busy.disabled).toBe(true);
    // Until the answer is there, the question can't be put away either.
    tap("Close");
    await settle();
    expect(question()).toBe(sheet);
    expect(fake.linkBill).toHaveBeenCalledTimes(1);
    answer(await moves());
    await gone();
    expect(await screen.findAllByText("The bill is now in your account.")).toHaveLength(1);
  });

  describe("after Not now", () => {
    it("stays readable on the bill page, and can be linked later", async () => {
      signedInAs(MEMBER, makeAccount());
      await open("/bill");
      await asked();
      tap("Not now");
      await gone();
      expect(fake.linkBill).not.toHaveBeenCalled();
      const card = screen.getByTestId("guest-bill");
      expect(card.textContent).toContain("Table A01");
      expect(within(card).getAllByTestId("bill-round")).toHaveLength(2);
      expect(card.textContent).toContain("Latte 0001");
      expect(card.textContent).toContain("Latte 0002");
      expect(within(card).getByTestId("bill-total").textContent).toBe("75.00");
      expect(screen.queryByText("Nothing ordered yet")).toBeNull();

      // A refresh does not ask again, and loses nothing.
      await open("/bill");
      expect(question()).toBeNull();
      expect(within(screen.getByTestId("guest-bill")).getAllByTestId("bill-round")).toHaveLength(2);

      tap("Link bill");
      const sheet = await asked();
      fireEvent.click(within(sheet).getByRole("button", { name: "Link bill" }));
      await gone();
      expect(fake.linkBill).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId("guest-bill")).toBeNull();
      expect(totals()).toEqual(["75.00"]);
    });

    it("is the guest's own again after signing out, and the next sign-in is asked anew", async () => {
      signedInAs(MEMBER, makeAccount());
      await open("/bill");
      await asked();
      tap("Close");
      await gone();
      await signOut();
      goTo("My bill");
      await waitFor(() => expect(screen.getAllByTestId("bill-round")).toHaveLength(2));
      expect(totals()).toEqual(["75.00"]);
      expect(screen.queryByTestId("guest-bill")).toBeNull();
      fake.accounts.set(OTHER_MEMBER, makeAccount());
      await sessionBecomes(OTHER_MEMBER);
      await asked();
    });

    it("can be reached without a table, from My orders", async () => {
      window.localStorage.removeItem("mochi-dining");
      signedInAs(MEMBER, makeAccount());
      await open("/orders");
      await asked();
      tap("Not now");
      await gone();
      const note = screen.getByTestId("guest-bill-note");
      expect(note.textContent).toContain("Table A01");
      expect(note.textContent).toContain("RM 75.00");
      fireEvent.click(within(note).getByRole("link", { name: "View bill" }));
      await settle();
      expect(within(screen.getByTestId("guest-bill")).getAllByTestId("bill-round")).toHaveLength(2);
    });

    it("goes from the page once it is paid at the counter", async () => {
      holdTheClock();
      signedInAs(MEMBER, makeAccount());
      await open("/bill");
      await asked();
      tap("Not now");
      expect(await screen.findByTestId("guest-bill")).toBeTruthy();
      fake.guestBills = [];
      await pass(FALLBACK_POLL_MS + 100);
      expect(screen.queryByTestId("guest-bill")).toBeNull();
    });
  });

  describe("when linking does not work", () => {
    it("says that nothing changed, keeps the bill and can be tried again", async () => {
      fake.linkBill.mockRejectedValueOnce(new Error("No connection"));
      fake.linkBill.mockResolvedValueOnce({ ok: false, error: "failed" });
      signedInAs(MEMBER, makeAccount());
      await open("/bill");
      const sheet = await asked();
      for (let turn = 1; turn <= 2; turn++) {
        fireEvent.click(within(sheet).getByRole("button", { name: "Link bill" }));
        await waitFor(() =>
          expect(within(sheet).getByRole("alert").textContent).toContain("It's unchanged"),
        );
        await within(sheet).findByRole("button", { name: "Link bill" });
        expect(fake.linkBill).toHaveBeenCalledTimes(turn);
      }
      expect(within(screen.getByTestId("guest-bill")).getAllByTestId("bill-round")).toHaveLength(2);
      fireEvent.click(within(sheet).getByRole("button", { name: "Link bill" }));
      await gone();
      expect(totals()).toEqual(["75.00"]);
    });

    it("does not wait for ever for a server that never answers", async () => {
      fake.linkBill.mockImplementation(() => new Promise(() => {}));
      signedInAs(MEMBER, makeAccount());
      await open("/bill");
      const sheet = await asked();
      holdTheClock();
      fireEvent.click(within(sheet).getByRole("button", { name: "Link bill" }));
      await pass(ANSWER_MS + 100);
      expect(within(sheet).getByRole("alert").textContent).toContain("It's unchanged");
      tap("Not now");
      expect(screen.getByTestId("guest-bill")).toBeTruthy();
    });

    it.each([
      ["paid", "no longer open"],
      ["paying", "being paid at the counter right now"],
      ["not_found", "no longer open"],
      ["expired", "pay at the counter"],
    ])("says why there is nothing to try again: %s", async (error, words) => {
      fake.linkBill.mockImplementation(async () => {
        fake.guestBills = [];
        return { ok: false, error };
      });
      signedInAs(MEMBER, makeAccount());
      await open("/bill");
      fireEvent.click(within(await asked()).getByRole("button", { name: "Link bill" }));
      await gone();
      expect((await screen.findByText(/can't be linked/)).textContent).toContain(words);
      expect(fake.linkBill).toHaveBeenCalledTimes(1);
    });
  });

  it("says that an open bill of the account at this table will take it in", async () => {
    const own = { ...billOf([]), id: OWN };
    const orders = [round("0003", 20, { sessionId: OWN, pointsPending: true, pointsEarned: 20 })];
    signedInAs(MEMBER, makeAccount({ orders, bills: [own] }));
    await open("/bill");
    expect((await asked()).textContent).toContain("The two will become one bill");
    tap("Not now");
    await gone();
    // Until then they are two bills, each with its own total.
    expect(within(screen.getByTestId("guest-bill")).getByTestId("bill-total").textContent).toBe(
      "75.00",
    );
    expect(totals().sort()).toEqual(["20.00", "75.00"]);

    signedInAs(MEMBER, makeAccount({ orders, bills: [{ ...own, table: "A02" }] }));
    window.sessionStorage.clear();
    await open("/bill");
    expect((await asked()).textContent).not.toContain("become one");
  });

  it("is asked about one bill at a time", async () => {
    const bills = [billOf([round("0001", 30)]), billOf([round("0009", 12)], OWN, "A02")];
    fake.guestBills = bills;
    signedInAs(MEMBER, makeAccount());
    await open("/bill");
    expect((await asked()).textContent).toContain("Table A01");
    tap("Not now");
    await waitFor(() => expect(question()?.textContent).toContain("Table A02"));
    tap("Not now");
    await gone();
    expect(screen.getAllByTestId("guest-bill")).toHaveLength(2);
  });

  it("leaves with the member who signs out while it is being asked", async () => {
    signedInAs(MEMBER, makeAccount());
    await open("/bill");
    await asked();
    await sessionBecomes(null);
    await gone();
    expect(screen.getAllByTestId("bill-round")).toHaveLength(2);
    expect(fake.linkBill).not.toHaveBeenCalled();
  });

  it("is asked in Chinese too", async () => {
    window.localStorage.setItem("mochi-lang", "zh");
    signedInAs(MEMBER, makeAccount());
    await open("/bill");
    const sheet = await screen.findByRole("dialog", { name: "把这张账单关联到您的账号？" });
    expect(sheet.textContent).toContain("A01 号桌");
    expect(sheet.textContent).toContain("RM 75.00");
    expect(sheet.textContent).not.toMatch(/link|account|bill/i);
    tap("暂不关联");
    await gone();
    expect(screen.getByTestId("guest-bill").textContent).toContain("不在您的账号中");
    tap("关联账单");
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "关联账单" }),
    );
    expect(await screen.findByText("账单已关联到您的账号。")).toBeTruthy();
  });

  it("does not come up over signing in, a new password or the question how to order", async () => {
    signedInAs(MEMBER, makeAccount());
    await open("/reset-password");
    expect(question()).toBeNull();
    window.localStorage.removeItem("mochi-dining");
    await open("/menu");
    // The menu asks how to order first; the bill is asked about after that.
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("says when it could not be checked, instead of looking like there is none", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    fake.trouble.set("guestBills", "fails");
    signedInAs(MEMBER, makeAccount());
    await open("/bill");
    expect(question()).toBeNull();
    const problem = screen.getByTestId("load-problem");
    expect(problem.textContent).toContain("before you signed in");
    fake.trouble.clear();
    fireEvent.click(within(problem).getByRole("button", { name: "Try again" }));
    await asked();
  });
});

it("never comes up for a guest, or for a member without such a bill", async () => {
  await open("/bill");
  expect(question()).toBeNull();
  await sessionBecomes(MEMBER);
  expect(question()).toBeNull();
  expect(screen.queryByTestId("guest-bill")).toBeNull();
  expect(fake.linkBill).not.toHaveBeenCalled();
});
