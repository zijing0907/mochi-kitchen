import { act, fireEvent, screen } from "@testing-library/react";
import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { SharedDevice, TicketResult } from "@/lib/device";

import {
  fake,
  hasPin,
  holdTheClock,
  isAtTablet,
  isTablet,
  klcc,
  open,
  pass,
  ringBell,
  settle,
  staffAt,
  tap,
  typePin,
} from "./app";

const TICKET = "cccccccc-0000-4000-8000-000000000001";
const ready = (hasPin = false): TicketResult => ({
  result: "ready",
  ticket: TICKET,
  name: "Mei Lin",
  role: "cashier",
  hasPin,
});

const title = () => screen.getByRole("heading", { level: 1 }).textContent;
const problem = () => screen.queryByRole("alert")?.textContent;
const steps = () => screen.getAllByRole("listitem").map((step) => step.textContent);
const now = () =>
  screen.getAllByRole("listitem").find((step) => step.getAttribute("aria-current"))?.textContent;
const email = () => screen.getByLabelText<HTMLInputElement>("Staff email");
const password = () => screen.getByLabelText<HTMLInputElement>("Password");
const verify = async (name = "meilin", secret = "a password") => {
  fireEvent.change(email(), { target: { value: name } });
  fireEvent.change(password(), { target: { value: secret } });
  tap("Verify identity");
  await settle();
};
/** From the lock screen to choosing a PIN. */
const openAndVerify = async (path = "/staff/pin") => {
  const app = await open(path);
  await verify();
  return app;
};

beforeEach(() => {
  isTablet();
  fake.startPin.mockResolvedValue(ready());
  // The database refuses some, and says no more about it.
  fake.choosePin.mockImplementation(
    async ({ data: { pin, again } }: { data: { pin: string; again: string | null } }) => {
      if (["123456", "583014"].includes(pin)) return "refused";
      if (again === null) return "free";
      return again === pin ? "saved" : "mismatch";
    },
  );
});
afterEach(() => {
  Reflect.deleteProperty(navigator, "onLine");
});

describe("the first PIN", () => {
  it("takes three steps: verify, create, confirm", async () => {
    const app = await open("/staff/lock");
    fireEvent.click(screen.getByRole("link", { name: "First time? Set up PIN" }));
    await settle();
    expect(app.url()).toBe("/staff/pin");
    expect(title()).toBe("Set up your PIN");
    expect(steps()).toEqual(["1Verify", "2Create PIN", "3Confirm PIN"]);
    expect(now()).toBe("1Verify");

    await verify();
    expect(fake.prove).toHaveBeenCalledExactlyOnceWith({
      email: "meilin@mochi.com",
      password: "a password",
    });
    expect(fake.startPin).toHaveBeenCalledExactlyOnceWith({ data: { token: "meilin@mochi.com" } });
    expect(title()).toBe("Create your PIN");
    expect(now()).toBe("2Create PIN");
    expect(document.body).toHaveTextContent(/Welcome, Mei Lin!\s*Cashier, KLCC/);

    await typePin("470291");
    expect(title()).toBe("Confirm your PIN");
    expect(fake.choosePin).toHaveBeenLastCalledWith({
      data: { ticket: TICKET, pin: "470291", again: null },
    });
    await typePin("470291");
    expect(fake.choosePin).toHaveBeenLastCalledWith({
      data: { ticket: TICKET, pin: "470291", again: "470291" },
    });
    expect(title()).toBe("Your PIN is ready");
    // Choosing a PIN opens nothing, and leaves no sign-in on the tablet.
    expect((fake.device as SharedDevice).desk).toBeNull();
    expect(fake.session).toBeNull();
    expect(fake.signIn).not.toHaveBeenCalled();
    expect(fake.endProof).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    fireEvent.click(screen.getByRole("link", { name: "Back to lock screen" }));
    await settle();
    expect(app.url()).toBe("/staff/lock");
  });

  it.each([
    ["easy to guess", "123456"],
    ["a colleague's", "583014"],
  ])("refuses one that is %s, without a word about why", async (_, pin) => {
    await openAndVerify();
    await typePin(pin);
    expect(title()).toBe("Create your PIN");
    expect(problem()).toBe("This PIN can't be used. Choose another.");
    await typePin("4");
    expect(problem()).toBeUndefined();
  });

  it("must be typed the same twice", async () => {
    await openAndVerify();
    await typePin("470291");
    await typePin("470292");
    expect(title()).toBe("Confirm your PIN");
    expect(problem()).toBe("That isn't the same PIN. Enter it again.");
    tap("Choose a different PIN");
    expect(title()).toBe("Create your PIN");
    expect(problem()).toBeUndefined();
    await typePin("926038");
    await typePin("926038");
    expect(title()).toBe("Your PIN is ready");
  });

  it("starts over when a colleague was quicker with the same one", async () => {
    await openAndVerify();
    await typePin("470291");
    fake.choosePin.mockResolvedValueOnce("refused");
    await typePin("470291");
    expect(title()).toBe("Create your PIN");
    expect(problem()).toBe("This PIN can't be used. Choose another.");
  });

  it("asks for the password again when it took too long", async () => {
    await openAndVerify();
    fake.choosePin.mockResolvedValueOnce("expired");
    await typePin("470291");
    expect(title()).toBe("Set up your PIN");
    expect(problem()).toBe("Please verify your account again to choose a PIN.");
  });

  it("says so when they have one already", async () => {
    fake.startPin.mockResolvedValue(ready(true));
    await openAndVerify();
    expect(title()).toBe("Create a new PIN");
    expect(document.body).toHaveTextContent("You have a PIN already. This one replaces it.");
  });
});

describe("a forgotten PIN", () => {
  it("is replaced by a new one after the password", async () => {
    fake.startPin.mockResolvedValue(ready(true));
    const app = await open("/staff/lock");
    fireEvent.click(screen.getByRole("link", { name: "Forgot PIN?" }));
    await settle();
    expect(app.url()).toBe("/staff/pin?forgot=true");
    expect(title()).toBe("Forgot your PIN?");
    expect(steps()).toEqual(["1Verify", "2New PIN", "3Confirm"]);
    await verify();
    await typePin("926038");
    await typePin("926038");
    expect(title()).toBe("Your PIN is updated");
    expect(document.body).toHaveTextContent("Your old PIN no longer works.");
  });
});

describe("proving who they are", () => {
  it.each([
    [
      "a wrong password",
      new AuthApiError("no", 400, "invalid_credentials"),
      "That username or password isn't right.",
    ],
    ["too many tries", new AuthApiError("no", 429, "over_request_rate_limit"), /too many/i],
    ["no connection", new AuthRetryableFetchError("no", 0), /No connection/],
  ])("says what is wrong: %s", async (_, error, says) => {
    fake.prove.mockResolvedValue({ data: { session: null }, error });
    await openAndVerify();
    expect(title()).toBe("Set up your PIN");
    expect(problem()).toMatch(says);
    expect(password()).toHaveValue("");
    expect(fake.startPin).not.toHaveBeenCalled();
  });

  it.each([
    ["denied", "This account doesn't work at KLCC."],
    ["too_many", "Too many PINs were refused today. Please try again tomorrow."],
  ])("says when the server says %s", async (result, says) => {
    fake.startPin.mockResolvedValue({ result });
    await openAndVerify();
    expect(title()).toBe("Set up your PIN");
    expect(problem()).toBe(says);
  });

  it("asks once, however often somebody presses", async () => {
    let answer = (_: object) => {};
    fake.prove.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await openAndVerify();
    fireEvent.submit(password().closest("form")!);
    fireEvent.submit(password().closest("form")!);
    expect(fake.prove).toHaveBeenCalledOnce();
    answer({ data: { session: { access_token: "meilin@mochi.com" } }, error: null });
    await settle();
    expect(title()).toBe("Create your PIN");
  });

  it("asks browsers not to keep the password", async () => {
    await open("/staff/pin");
    expect(email()).toHaveAttribute("autocomplete", "off");
    expect(password()).toHaveAttribute("autocomplete", "off");
    expect(password()).toHaveAttribute("type", "password");
  });
});

describe("walking away", () => {
  beforeEach(holdTheClock);

  it("goes back to the lock screen, so nobody else chooses their PIN", async () => {
    const app = await openAndVerify();
    expect(title()).toBe("Create your PIN");
    await pass(80_000);
    expect(app.url()).toBe("/staff/pin");
    await pass(15_000);
    expect(app.url()).toBe("/staff/lock");
    expect(document.body).not.toHaveTextContent("Mei Lin");
  });

  it("can be done on purpose at any time", async () => {
    const app = await openAndVerify();
    fireEvent.click(screen.getByRole("link", { name: "Cancel" }));
    await settle();
    expect(app.url()).toBe("/staff/lock");
  });
});

describe("where PINs are chosen", () => {
  it("is a locked tablet, not somebody's own browser", async () => {
    fake.device = { status: "none" };
    const app = await open("/staff/pin");
    expect(app.url()).toBe("/staff/login");
  });

  it("is not one that somebody is using", async () => {
    isAtTablet(staffAt([klcc, "cashier"]));
    const app = await open("/staff/pin");
    expect(app.url()).toBe("/staff");
  });

  it("is not one that is taken back meanwhile", async () => {
    const app = await openAndVerify();
    fake.device = { status: "revoked", name: "KLCC Counter 01", branchId: klcc.id };
    await ringBell();
    expect(app.url()).toBe("/staff/lock");
    expect(title()).toBe("Device access revoked");
  });

  it("waits for the connection, and goes on where they were", async () => {
    await openAndVerify();
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    act(() => void window.dispatchEvent(new Event("offline")));
    await settle();
    expect(title()).toBe("You're offline");
    expect(screen.queryByTestId("pin-dots")).toBeNull();
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    act(() => void window.dispatchEvent(new Event("online")));
    await settle();
    expect(title()).toBe("Create your PIN");
  });
});

it("opens the tablet with the new PIN, and not with the old one", async () => {
  const me = staffAt([klcc, "cashier"]);
  hasPin("470291", me);
  fake.startPin.mockResolvedValue(ready(true));
  fake.choosePin.mockImplementation(async ({ data }: { data: { pin: string; again: string } }) => {
    if (data.again === null) return "free";
    fake.pins.clear();
    hasPin(data.pin, me);
    return "saved";
  });
  const app = await openAndVerify("/staff/pin?forgot=true");
  await typePin("926038");
  await typePin("926038");
  fireEvent.click(screen.getByRole("link", { name: "Back to lock screen" }));
  await settle();
  await typePin("470291");
  expect(problem()).toBe("Wrong PIN. 4 tries left.");
  await typePin("926038");
  expect(app.url()).toBe("/staff");
});
