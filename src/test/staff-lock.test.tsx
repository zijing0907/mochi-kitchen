import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deskShown } from "@/lib/desk-shown";
import type { SharedDevice } from "@/lib/device";
import { requireStaff } from "@/lib/require-staff";

import {
  ADMIN,
  fake,
  hasPin,
  holdTheClock,
  isAtTablet,
  isTablet,
  klcc,
  MEMBER,
  open,
  OTHER_MEMBER,
  pass,
  ringBell,
  settle,
  staffAt,
  tap,
  typePin,
  worksAs,
} from "./app";
import { ago, makeRound, makeTable, startOver } from "./staff-data";

const PIN = "470291";
const meiLin = { ...staffAt([klcc, "cashier"]), name: "Mei Lin" };
const arif = { ...staffAt([klcc, "kitchen"]), name: "Arif" };
const hana = { ...staffAt([klcc, "manager"]), name: "Hana Lim" };

const title = () => screen.getByRole("heading", { level: 1 }).textContent;
const page = () => document.body.textContent;
/** The bar on top. The pages have headers of their own. */
const bar = () => screen.getAllByRole("banner")[0];
const locked = () => title() === "Enter your PIN";
const digits = () => screen.getByTestId("pin-dots").getAttribute("aria-label");
const parts = () =>
  within(screen.getByRole("navigation", { name: "Staff pages" }))
    .getAllByRole("listitem")
    .map((item) => item.textContent);
/** The internet goes, or comes back. */
const connection = async (is: "gone" | "back") => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => is === "back" });
  if (is === "gone") fake.trouble.set("device", "fails");
  else fake.trouble.delete("device");
  act(() => void window.dispatchEvent(new Event(is === "back" ? "online" : "offline")));
  await settle();
};
/** The same tablet has the staff pages open in another window too, and something was done there. */
const otherWindowSays = async (key: string, value: object) => {
  window.localStorage.setItem(key, JSON.stringify(value));
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key })));
  await settle();
};
const desk = () => (fake.device as SharedDevice).desk;

beforeEach(() => {
  startOver();
  isTablet();
  hasPin(PIN, meiLin);
  hasPin("583014", arif, OTHER_MEMBER);
  fake.staffOrders = [makeRound(makeTable("A01"), { status: "preparing", since: ago(3) })];
});
afterEach(() => {
  Reflect.deleteProperty(navigator, "onLine");
});

describe("a locked tablet", () => {
  it("says which one it is, and nothing about who works here", async () => {
    fake.team = { members: [{ name: "Mei Lin" }], invites: [] };
    const app = await open("/staff/lock");
    expect(title()).toBe("Enter your PIN");
    expect(screen.getByTestId("device-name")).toHaveTextContent("KLCC Counter 01");
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent("Online");
    expect(screen.getByTestId("lock-clock")).toHaveTextContent("12:00PMMonday, 15 June");
    expect(page()).not.toMatch(/Mei Lin|Arif/);
    expect(fake.asked.get("team")).toBeUndefined();
    expect(app.url()).toBe("/staff/lock");
  });

  it.each(["/staff", "/staff/orders", "/staff/team", "/staff/devices", "/staff/login"])(
    "is what %s leads to",
    async (path) => {
      const app = await open(path);
      expect(app.url()).toBe("/staff/lock");
      expect(fake.asked.get("openOrders")).toBeUndefined();
    },
  );

  it("speaks Chinese too", async () => {
    window.localStorage.setItem("mochi-lang", "zh");
    await open("/staff/lock");
    expect(title()).toBe("输入您的 PIN 码");
    expect(screen.getByTestId("lock-clock")).toHaveTextContent("6月15日星期一");
  });

  it("is not there in somebody's own browser", async () => {
    fake.device = { status: "none" };
    const app = await open("/staff/lock");
    expect(app.url()).toBe("/staff/login");
  });

  it("ends the personal sign-in that was left on it", async () => {
    worksAs(ADMIN);
    const app = await open("/staff");
    expect(app.url()).toBe("/staff/lock");
    expect(fake.session).toBeNull();
  });
});

describe("the keypad", () => {
  it("opens the tablet by itself after six digits", async () => {
    const app = await open("/staff/lock");
    await typePin("47029");
    expect(digits()).toBe("5 of 6 digits entered");
    expect(fake.enterPin).not.toHaveBeenCalled();
    await typePin("1");
    expect(fake.enterPin).toHaveBeenCalledExactlyOnceWith({ data: { pin: PIN } });
    expect(app.url()).toBe("/staff");
    expect(bar()).toHaveTextContent(/Mei Lin.*Cashier/);
  });

  it("can take back one digit, or all of them", async () => {
    await open("/staff/lock");
    await typePin("123");
    tap("Delete the last digit");
    expect(digits()).toBe("2 of 6 digits entered");
    tap("Clear");
    expect(digits()).toBe("0 of 6 digits entered");
  });

  it("works with a keyboard, and shows none of the digits", async () => {
    const app = await open("/staff/lock");
    for (const key of ["4", "7", "x", "9", "Backspace"]) fireEvent.keyDown(window, { key });
    expect(digits()).toBe("2 of 6 digits entered");
    // As text there are only the keys themselves.
    expect(page()).not.toContain("47");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(digits()).toBe("0 of 6 digits entered");
    for (const key of PIN) fireEvent.keyDown(window, { key });
    await settle();
    expect(app.url()).toBe("/staff");
  });

  it("asks once, however quickly somebody types on", async () => {
    let answer = (_: object) => {};
    fake.enterPin.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await open("/staff/lock");
    await typePin(PIN);
    for (const key of "999999") fireEvent.keyDown(window, { key });
    expect(fake.enterPin).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "5" })).toBeDisabled();
    answer({ result: "wrong", left: 4 });
    await settle();
    expect(digits()).toBe("0 of 6 digits entered");
    expect(screen.getByRole("button", { name: "5" })).toBeEnabled();
  });

  it("forgets half a PIN of somebody who was called away", async () => {
    holdTheClock();
    await open("/staff/lock");
    await typePin("4702");
    await pass(31_000);
    expect(digits()).toBe("0 of 6 digits entered");
  });
});

describe("wrong PINs", () => {
  it("says how many tries are left, until the next one is typed", async () => {
    await open("/staff/lock");
    await typePin("111111");
    expect(screen.getByRole("alert")).toHaveTextContent("Wrong PIN. 4 tries left.");
    await typePin("1");
    expect(screen.queryByRole("alert")).toBeNull();
    await typePin("11111");
    expect(screen.getByRole("alert")).toHaveTextContent("Wrong PIN. 3 tries left.");
  });

  it("needs a password after the fifth one, and signs in only whoever has typed it", async () => {
    fake.enterPassword.mockImplementation(async ({ data }: { data: { token: string } }) => {
      if (data.token !== "hana@mochi.com") return { result: "denied" };
      isAtTablet(hana, {}, OTHER_MEMBER);
      return { result: "open" };
    });
    const app = await open("/staff/lock");
    for (let i = 0; i < 5; i++) await typePin("111111");
    expect(title()).toBe("Verify to sign in");
    expect(screen.queryByTestId("pin-dots")).toBeNull();
    expect(page()).toContain("PIN sign-in paused");

    const verify = async (name: string, password: string) => {
      fireEvent.change(screen.getByLabelText("Staff email"), { target: { value: name } });
      fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
      tap("Verify and sign in");
      await settle();
    };
    // Somebody from another branch.
    await verify("jiawei", "a password");
    expect(screen.getByRole("alert")).toHaveTextContent("This account doesn't work at KLCC.");
    expect(screen.getByLabelText("Password")).toHaveValue("");
    expect(app.url()).toBe("/staff/lock");

    await verify("hana", "a password");
    expect(fake.prove).toHaveBeenLastCalledWith({
      email: "hana@mochi.com",
      password: "a password",
    });
    expect(app.url()).toBe("/staff");
    expect(bar()).toHaveTextContent("Hana Lim");
    // The tablet belongs to all of them, so no sign-in stays in its browser.
    expect(fake.session).toBeNull();
    expect(fake.signIn).not.toHaveBeenCalled();
  });

  it("stays like that when the page is loaded again", async () => {
    isTablet({ paused: true });
    await open("/staff/lock");
    expect(title()).toBe("Verify to sign in");
    await open("/staff/lock");
    expect(title()).toBe("Verify to sign in");
  });

  it("asks nobody while something is missing", async () => {
    isTablet({ paused: true });
    await open("/staff/lock");
    tap("Verify and sign in");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter your username.");
    fireEvent.change(screen.getByLabelText("Staff email"), { target: { value: "hana" } });
    tap("Verify and sign in");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter your password.");
    expect(fake.prove).not.toHaveBeenCalled();
  });
});

describe("switching staff", () => {
  it("leaves nothing of whoever was there before", async () => {
    const app = await open("/staff/lock");
    await typePin(PIN);
    expect(parts()).toEqual(["Overview", "Orders", "Cashier"]);
    const before = desk()!.id;
    tap("Lock");
    await settle();
    expect(app.url()).toBe("/staff/lock");
    expect(page()).not.toMatch(/Mei Lin|Table A01/);
    expect(app.kept()).not.toMatch(/Mei Lin|A01/);
    expect(fake.lockings).toEqual([{ closed: before, byItself: false }]);

    fake.asked.clear();
    await typePin("583014");
    expect(app.url()).toBe("/staff");
    expect(bar()).toHaveTextContent(/Arif.*Kitchen staff/);
    expect(page()).not.toContain("Mei Lin");
    expect(desk()!.id).not.toBe(before);
    // Nothing of what Mei Lin had loaded is shown to him: it is all asked for again.
    expect(fake.asked.get("openOrders")).toBe(1);
  });

  it("shows everybody the pages of their own role", async () => {
    hasPin("926038", hana);
    await open("/staff/lock");
    await typePin("926038");
    expect(parts()).toEqual(["Overview", "Orders", "Kitchen", "Cashier", "Team", "Devices"]);
    tap("Lock");
    await settle();
    await typePin(PIN);
    expect(parts()).toEqual(["Overview", "Orders", "Cashier"]);
  });

  it("begins at the first page when somebody else took over in another window", async () => {
    isAtTablet(meiLin);
    const app = await open("/staff/orders");
    isAtTablet(arif, {}, OTHER_MEMBER);
    await ringBell();
    expect(app.url()).toBe("/staff");
    expect(bar()).toHaveTextContent("Arif");
    expect(page()).not.toContain("Mei Lin");
    expect(app.kept()).not.toContain(MEMBER);
  });

  it("stays locked when an answer from before comes in late", async () => {
    isAtTablet(meiLin);
    const app = await open("/staff");
    let arrives = () => {};
    fake.late.set("device", new Promise<void>((resolve) => (arrives = resolve)));
    await ringBell();
    fake.late.clear();
    tap("Lock");
    arrives();
    await settle();
    expect(app.url()).toBe("/staff/lock");
    expect(deskShown()).toBeNull();
    expect(app.kept()).not.toContain("Mei Lin");
  });

  it("does not open again with the browser's back button", async () => {
    isAtTablet(meiLin);
    const app = await open("/staff/orders");
    tap("Lock");
    await settle();
    act(() => app.back());
    await settle();
    expect(app.url()).toBe("/staff/lock");
    expect(page()).not.toContain("Table A01");
  });

  it("locks every window of the tablet together", async () => {
    isAtTablet(meiLin);
    const app = await open("/staff");
    await otherWindowSays("mochi-staff-closed", { desk: desk()!.id, byItself: false, told: true });
    expect(app.url()).toBe("/staff/lock");
    expect(page()).not.toContain("Mei Lin");
  });

  it("is the way out in the account menu too, where nobody signs out", async () => {
    isAtTablet(meiLin);
    const app = await open("/staff");
    fireEvent.keyDown(screen.getByRole("button", { name: /Mei Lin/ }), { key: "Enter" });
    expect(screen.queryByRole("menuitem", { name: /Sign out/ })).toBeNull();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Lock or switch staff" }));
    await settle();
    expect(app.url()).toBe("/staff/lock");
  });
});

describe("nobody uses the tablet", () => {
  const warning = () => screen.queryByTestId("still-there");
  /** Fingers on the screen. */
  const touch = () => fireEvent.pointerDown(document.body);
  beforeEach(() => {
    isAtTablet(meiLin);
    holdTheClock();
  });

  it("asks after four and a half minutes, and locks after five", async () => {
    const app = await open("/staff");
    touch();
    const { id } = desk()!;
    await pass(4 * 60_000 + 25_000);
    expect(warning()).toBeNull();
    await pass(6_000);
    expect(warning()).toHaveTextContent(/Still there\?.*This screen will lock in \d+ seconds\./);
    await pass(30_000);
    expect(app.url()).toBe("/staff/lock");
    expect(locked()).toBe(true);
    expect(warning()).toBeNull();
    expect(fake.lockings).toEqual([{ closed: id, byItself: true }]);
  });

  it("goes on for whoever says so, from the start", async () => {
    const app = await open("/staff");
    touch();
    await pass(4 * 60_000 + 40_000);
    tap("Stay signed in");
    expect(warning()).toBeNull();
    await pass(4 * 60_000);
    expect(warning()).toBeNull();
    expect(app.url()).toBe("/staff");
  });

  it("needs an answer once it asks, not just any touch", async () => {
    const app = await open("/staff");
    touch();
    await pass(4 * 60_000 + 40_000);
    touch();
    await pass(2_000);
    expect(warning()).not.toBeNull();
    await pass(20_000);
    expect(app.url()).toBe("/staff/lock");
  });

  it("can be locked right there", async () => {
    const app = await open("/staff");
    touch();
    await pass(4 * 60_000 + 40_000);
    const { id } = desk()!;
    tap("Lock now");
    await settle();
    expect(app.url()).toBe("/staff/lock");
    // Somebody did this, so it was not by itself.
    expect(fake.lockings).toEqual([{ closed: id, byItself: false }]);
  });

  it("does not count while somebody is using it, here or in another window", async () => {
    await open("/staff");
    for (let minute = 0; minute < 8; minute++) {
      touch();
      await pass(60_000);
    }
    expect(warning()).toBeNull();
    await pass(3 * 60_000);
    window.localStorage.setItem("mochi-staff-touched", String(Date.now()));
    await pass(3 * 60_000);
    expect(warning()).toBeNull();
  });

  it("is locked when it was asleep for too long", async () => {
    await open("/staff");
    touch();
    const { id } = desk()!;
    cleanup();
    // Nothing ran in the meantime.
    vi.setSystemTime(Date.now() + 6 * 60_000);
    const app = await open("/staff");
    expect(app.url()).toBe("/staff/lock");
    expect(fake.lockings).toEqual([{ closed: id, byItself: true }]);
  });

  it("never locks a kitchen display", async () => {
    isAtTablet(arif, { kind: "kitchen", lockMinutes: null });
    const app = await open("/staff");
    await pass(30 * 60_000);
    expect(warning()).toBeNull();
    expect(app.url()).toBe("/staff");
  });

  it("never locks somebody's own browser", async () => {
    fake.device = { status: "none" };
    worksAs(meiLin);
    const app = await open("/staff");
    await pass(30 * 60_000);
    expect(app.url()).toBe("/staff");
    expect(screen.queryByRole("button", { name: "Lock" })).toBeNull();
  });
});

describe("without a connection", () => {
  it("lets nobody in, and goes on by itself once it is back", async () => {
    const app = await open("/staff/lock");
    await connection("gone");
    expect(title()).toBe("You're offline");
    expect(screen.queryByTestId("pin-dots")).toBeNull();
    for (const key of PIN) fireEvent.keyDown(window, { key });
    await settle();
    expect(fake.enterPin).not.toHaveBeenCalled();
    await connection("back");
    expect(locked()).toBe(true);
    await typePin(PIN);
    expect(app.url()).toBe("/staff");
  });

  it("tries again when asked to, and by itself", async () => {
    holdTheClock();
    fake.trouble.set("device", "fails");
    await open("/staff");
    await pass(3_000);
    expect(title()).toBe("You're offline");
    const asked = fake.asked.get("device")!;
    await pass(6_000);
    expect(fake.asked.get("device")).toBeGreaterThan(asked);
    fake.trouble.delete("device");
    tap("Retry");
    await pass(1_000);
    expect(locked()).toBe(true);
  });

  it("still locks at once, and tells the server later", async () => {
    isAtTablet(meiLin);
    holdTheClock();
    const app = await open("/staff");
    const { id } = desk()!;
    await connection("gone");
    tap("Lock");
    await pass(3_000);
    expect(app.url()).toBe("/staff/lock");
    expect(page()).not.toContain("Mei Lin");
    expect(desk()?.id).toBe(id);
    await connection("back");
    await pass(3_000);
    expect(fake.lockings).toEqual([{ closed: id, byItself: false }]);
    expect(desk()).toBeNull();
    expect(app.url()).toBe("/staff/lock");
  });

  it("says that the PIN could not be checked", async () => {
    fake.enterPin.mockRejectedValue(new Error("No connection"));
    await open("/staff/lock");
    await typePin(PIN);
    expect(screen.getByRole("alert")).toHaveTextContent(/connection/i);
    expect(locked()).toBe(true);
  });
});

describe("a tablet that was taken back", () => {
  it("says so at once, whoever is at it, and leaves the way to approve it again", async () => {
    isAtTablet(meiLin);
    const app = await open("/staff/orders");
    fake.device = { status: "revoked", name: "KLCC Counter 01", branchId: klcc.id };
    await ringBell();
    expect(app.url()).toBe("/staff/lock");
    expect(title()).toBe("Device access revoked");
    expect(page()).not.toMatch(/Mei Lin|Table A01/);
    expect(screen.queryByTestId("pin-dots")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Manager sign-in" }));
    await settle();
    expect(app.url()).toBe("/staff/login?next=device");
  });

  it("hears of it when it comes back online", async () => {
    isAtTablet(meiLin);
    const app = await open("/staff");
    await connection("gone");
    fake.device = { status: "revoked", name: "KLCC Counter 01", branchId: klcc.id };
    await connection("back");
    expect(app.url()).toBe("/staff/lock");
    expect(title()).toBe("Device access revoked");
  });

  it("says when nobody used it for a long time", async () => {
    fake.device = { status: "expired", name: "KLCC Counter 01", branchId: klcc.id };
    await open("/staff");
    expect(title()).toBe("Authorise this device again");
  });

  it("does not get in the way of whoever signs in to it with their own account", async () => {
    fake.device = { status: "revoked", name: "KLCC Counter 01", branchId: klcc.id };
    worksAs(hana);
    const app = await open("/staff");
    expect(app.url()).toBe("/staff");
    expect(bar()).toHaveTextContent("Hana Lim");
  });
});

it("says at once on the lock screen too that it was taken back", async () => {
  await open("/staff/lock");
  fake.device = { status: "revoked", name: "KLCC Counter 01", branchId: klcc.id };
  await ringBell();
  expect(title()).toBe("Device access revoked");
});

it("asks for the PIN again once somebody may not work here any more", async () => {
  isAtTablet(meiLin);
  const app = await open("/staff");
  isTablet();
  fake.pins.delete(PIN);
  await ringBell();
  expect(app.url()).toBe("/staff/lock");
  await typePin(PIN);
  expect(screen.getByRole("alert")).toHaveTextContent("Wrong PIN.");
});

describe("the sound while it is locked", () => {
  let notes = 0;
  beforeEach(() => {
    notes = 0;
    Object.assign(window, {
      AudioContext: class {
        state = "suspended";
        currentTime = 0;
        destination = {};
        async resume() {
          this.state = "running";
        }
        createOscillator() {
          const start = () => void notes++;
          return { frequency: {}, connect: (to: object) => to, start, stop() {} };
        }
        createGain() {
          const gain = { setValueAtTime() {}, exponentialRampToValueAtTime() {} };
          return { gain, connect: (to: object) => to };
        }
      },
    });
  });
  afterEach(() => {
    Reflect.deleteProperty(window, "AudioContext");
  });
  const newOrder = async (code: string) => {
    fake.newCodes = [...fake.newCodes, code];
    await ringBell();
  };

  it("comes for a new order, which is not shown", async () => {
    fake.newCodes = ["known already"];
    await open("/staff/lock");
    fireEvent.click(document.body);
    await settle();
    expect(notes).toBe(0);
    await newOrder("a code");
    expect(notes).toBe(2);
    expect(page()).not.toMatch(/a code|new order/i);
    // Ringing for something else is no new order.
    await ringBell();
    expect(notes).toBe(2);
  });

  it("does not come for what was there before the page was opened", async () => {
    await open("/staff/lock");
    fireEvent.click(document.body);
    await settle();
    cleanup();
    fake.newCodes = ["from before"];
    await open("/staff/lock");
    expect(notes).toBe(0);
  });

  it("does not come where somebody has turned it off", async () => {
    window.localStorage.setItem("mochi-staff-sound", "off");
    await open("/staff/lock");
    fireEvent.click(document.body);
    await settle();
    await newOrder("a code");
    expect(notes).toBe(0);
    expect((fake.device as SharedDevice).news).toBeNull();
  });
});

it("tells the server which person's pages are asking", async () => {
  const says = async () => {
    const next = vi.fn();
    await requireStaff.options.client!({ next } as never);
    return (next.mock.lastCall![0] as { headers: object }).headers;
  };
  await open("/staff/lock");
  expect(await says()).toEqual({});
  expect(deskShown()).toBeNull();
  await typePin(PIN);
  expect(deskShown()).toBe(desk()!.id);
  expect(await says()).toEqual({ "x-mochi-desk": desk()!.id });
  tap("Lock");
  await settle();
  expect(deskShown()).toBeNull();
  expect(await says()).toEqual({});
});
