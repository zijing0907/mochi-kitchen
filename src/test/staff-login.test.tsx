import { AuthRetryableFetchError } from "@supabase/supabase-js";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ANSWER_MS } from "@/lib/load";

import {
  EMAIL,
  fake,
  holdTheClock,
  makeAccount,
  MEMBER,
  open,
  OTHER_MEMBER,
  pass,
  sessionBecomes,
  settle,
  signedInAs,
  tap,
} from "./app";

const LOGIN = "/staff/login";
const mei = makeAccount({ roles: ["staff"] });
const board = { allowed: true, isAdmin: false, orders: [], team: [], invites: [] };

const username = () => screen.getByLabelText<HTMLInputElement>("Work email");
const password = () => screen.getByLabelText<HTMLInputElement>("Password");
const problem = () => screen.findByRole("alert");
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const fillIn = (name = "meilin", secret = "honey-toast") => {
  type(username(), name);
  type(password(), secret);
};
const signIn = async (name?: string) => {
  fillIn(name);
  tap("Sign in");
  await settle();
};
/** The sign-in service lets this account in, as it does for every right password. */
const accepts = (userId: string, account = mei) =>
  fake.signIn.mockImplementation(async () => {
    signedInAs(userId, account);
    for (const listener of fake.listeners) listener("SIGNED_IN", fake.session);
    return { error: null };
  });
const refuses = (error: object) => fake.signIn.mockResolvedValue({ error });
const atTheDesk = () => screen.findByRole("heading", { name: "Staff desk" });

beforeEach(() => {
  fake.board = board;
  accepts(MEMBER);
});

describe("the staff sign-in page", () => {
  it("has the whole screen, without anything meant for customers", async () => {
    await open(LOGIN);
    expect(screen.getByRole("heading", { name: "Staff sign in" })).toBeVisible();
    expect(screen.getByText("Staff Portal")).toBeVisible();
    expect(screen.getByText("Authorised Personnel Only")).toBeVisible();
    expect(screen.getAllByText("Mochi's Little Kitchen").length).toBeGreaterThan(0);
    expect(document.getElementById("phone-frame")).toBeNull();
    expect(screen.queryByTestId("tab-bar")).toBeNull();
    for (const name of [/^Skip/, /Create account/, /Google/, /Lovable/]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });

  it("takes only the username, and adds the café's address to it", async () => {
    const page = await open(LOGIN);
    expect(screen.getByText("@mochi.com")).toBeVisible();
    await signIn();
    expect(fake.signIn).toHaveBeenCalledWith({
      email: "meilin@mochi.com",
      password: "honey-toast",
    });
    await atTheDesk();
    expect(page.url()).toBe("/staff");
  });

  it("does not repeat the café's address when all of it is typed", async () => {
    await open(LOGIN);
    type(username(), "Meilin@mochi.com");
    expect(username()).toHaveValue("Meilin");
  });

  it.each([
    ["", "honey-toast", "Enter your username.", username],
    ["mei lin", "honey-toast", "Type only the part before the @, such as meilin.", username],
    ["meilin", "", "Enter your password.", password],
  ])("asks for what is missing or wrong: %j, %j", async (name, secret, says, field) => {
    await open(LOGIN);
    fillIn(name, secret);
    tap("Sign in");
    expect(await problem()).toHaveTextContent(says);
    expect(field()).toHaveFocus();
    expect(field()).toBeInvalid();
    expect(fake.signIn).not.toHaveBeenCalled();
    // It goes once they carry on typing.
    type(field(), "x");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(field()).toBeValid();
  });

  it("sends staff with an address elsewhere to the sign-in that takes it", async () => {
    await open(LOGIN);
    await signIn("boss@example.test");
    expect(await problem()).toHaveTextContent("This page is for @mochi.com addresses.");
    expect(fake.signIn).not.toHaveBeenCalled();
    expect(
      screen.getByRole("link", { name: "Sign in with another address" }).getAttribute("href"),
    ).toBe("/auth?redirect=%2Fstaff");
  });

  it("shows and hides the password", async () => {
    await open(LOGIN);
    expect(password()).toHaveAttribute("type", "password");
    tap("Show password");
    expect(password()).toHaveAttribute("type", "text");
    tap("Hide password");
    expect(password()).toHaveAttribute("type", "password");
    // It is never left readable while signing in.
    tap("Show password");
    refuses({ code: "invalid_credentials", status: 400 });
    await signIn();
    expect(password()).toHaveAttribute("type", "password");
  });

  it("is there in Chinese too, and keeps what was typed", async () => {
    await open(LOGIN);
    fillIn("", "");
    type(username(), "meilin");
    tap("Switch language");
    expect(screen.getByRole("heading", { name: "员工登录" })).toBeVisible();
    expect(screen.getAllByText("麻薯的小小厨房").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("工作邮箱")).toHaveValue("meilin");
    fireEvent.click(screen.getByRole("button", { name: "登录" }));
    expect(await problem()).toHaveTextContent("请输入密码。");
  });
});

describe("signing in as staff", () => {
  it("sends one request, however often the button is pressed", async () => {
    let answer = (_: object) => {};
    fake.signIn.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await open(LOGIN);
    fillIn();
    const button = screen.getByRole("button", { name: "Sign in" });
    const form = button.closest("form")!;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(screen.getByRole("button", { name: "Signing in…" })).toBeDisabled();
    fireEvent.submit(form);
    expect(fake.signIn).toHaveBeenCalledTimes(1);

    await act(async () => answer({ error: { code: "invalid_credentials", status: 400 } }));
    expect(await problem()).toBeVisible();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  it.each([
    [
      "a wrong password",
      { code: "invalid_credentials", status: 400 },
      "That username or password isn't right.",
    ],
    [
      "an address nobody confirmed",
      { code: "email_not_confirmed", status: 400 },
      "Your email isn't confirmed yet. Open the link in the email we sent you, then sign in.",
    ],
    [
      "a blocked account",
      { code: "user_banned", status: 400 },
      "This account isn't on the café's staff list. Please ask an admin to add it.",
    ],
    [
      "too many tries",
      { code: "over_request_rate_limit", status: 429 },
      "Too many tries. Please wait a few minutes.",
    ],
    [
      "no connection",
      new AuthRetryableFetchError("Failed to fetch", 0),
      "No connection. Check the Wi-Fi and try again.",
    ],
    [
      "a fault at the sign-in service",
      { code: "unexpected_failure", status: 500 },
      "We couldn't sign you in. Please try again.",
    ],
  ])("says what went wrong: %s", async (_, error, says) => {
    refuses(error);
    const page = await open(LOGIN);
    await signIn();
    expect(await problem()).toHaveTextContent(says);
    expect(page.url()).toBe(LOGIN);
    expect(username()).toHaveValue("meilin");

    // And lets them try again.
    accepts(MEMBER);
    await signIn();
    await atTheDesk();
  });

  it("points staff with an address elsewhere the way after a wrong password too", async () => {
    refuses({ code: "invalid_credentials", status: 400 });
    await open(LOGIN);
    expect(screen.queryByRole("link", { name: "Sign in with another address" })).toBeNull();
    await signIn();
    expect(screen.getByRole("link", { name: "Sign in with another address" })).toBeVisible();
  });

  it("does not let a customer in, and does not leave their account open", async () => {
    accepts(OTHER_MEMBER, makeAccount({ displayName: "Cara Customer", phone: "+60123334444" }));
    const page = await open(LOGIN);
    await signIn("cara");
    expect(await problem()).toHaveTextContent(
      "This account isn't on the café's staff list. Please ask an admin to add it.",
    );
    expect(page.url()).toBe(LOGIN);
    expect(fake.session).toBeNull();
    expect(password()).toHaveValue("");
    expect(JSON.stringify({ ...window.localStorage, ...window.sessionStorage })).not.toMatch(
      /Cara|3334444/,
    );
  });

  it("does not let in a role whose address nobody confirmed", async () => {
    fake.access = { access: "unconfirmed" };
    await open(LOGIN);
    await signIn();
    expect(await problem()).toHaveTextContent("Your email isn't confirmed yet.");
    expect(fake.session).toBeNull();
  });

  it("lets nobody in while their role cannot be checked", async () => {
    fake.trouble.set("access", "fails");
    const page = await open(LOGIN);
    await signIn();
    expect(await problem()).toHaveTextContent("We couldn't sign you in. Please try again.");
    expect(page.url()).toBe(LOGIN);
    expect(fake.session).toBeNull();

    fake.trouble.clear();
    tap("Sign in");
    await atTheDesk();
  });

  it("does not wait for ever for an answer", async () => {
    holdTheClock();
    fake.signIn.mockImplementation(() => new Promise(() => {}));
    await open(LOGIN);
    await signIn();
    expect(screen.getByRole("button", { name: "Signing in…" })).toBeDisabled();
    await pass(ANSWER_MS);
    expect(await problem()).toHaveTextContent("No connection. Check the Wi-Fi and try again.");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });
});

describe("someone who is signed in already", () => {
  it("goes straight to the staff desk, if they are staff", async () => {
    signedInAs(MEMBER, mei);
    const page = await open(LOGIN);
    await atTheDesk();
    expect(page.url()).toBe("/staff");
    expect(fake.signIn).not.toHaveBeenCalled();
  });

  it("gets the form, if they are a customer, and stays signed in", async () => {
    signedInAs(OTHER_MEMBER, makeAccount());
    const page = await open(LOGIN);
    await settle();
    expect(page.url()).toBe(LOGIN);
    expect(username()).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(fake.session).not.toBeNull();
  });
});

describe("the staff pages", () => {
  it("ask for the staff sign-in, not the customers' one", async () => {
    const page = await open("/staff");
    expect(await screen.findByRole("heading", { name: "Staff sign in" })).toBeVisible();
    expect(page.url()).toBe(LOGIN);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("stay closed to a customer, who is not signed out for looking", async () => {
    signedInAs(OTHER_MEMBER, makeAccount());
    // Even if the desk itself were to answer.
    const page = await open("/staff");
    expect(await problem()).toHaveTextContent("This account isn't on the café's staff list.");
    expect(page.url()).toBe(`${LOGIN}?reason=denied`);
    expect(screen.queryByRole("heading", { name: "Staff desk" })).toBeNull();
    expect(fake.session).not.toBeNull();
    expect(screen.getByRole("link", { name: "Back to the café" })).toHaveAttribute("href", "/");
  });

  it("close when the session was ended somewhere else", async () => {
    signedInAs(MEMBER, mei);
    fake.access = { access: "ended" };
    const page = await open("/staff");
    expect(await problem()).toHaveTextContent("Your session has ended. Please sign in again.");
    expect(page.url()).toBe(`${LOGIN}?reason=ended`);
    expect(fake.session).toBeNull();
  });

  it("close when the session ends while one is open", async () => {
    signedInAs(MEMBER, mei);
    const page = await open("/staff");
    await atTheDesk();
    await sessionBecomes(null);
    expect(await problem()).toHaveTextContent("Your session has ended. Please sign in again.");
    expect(page.url()).toBe(`${LOGIN}?reason=ended`);
    expect(screen.queryByRole("heading", { name: "Staff desk" })).toBeNull();

    // The note goes once they are in again.
    fake.access = null;
    await signIn();
    await atTheDesk();
    expect(page.url()).toBe("/staff");
  });

  it.each(["session", "access"])(
    "do not mistake a lost connection for a sign-out: %s",
    async (what) => {
      signedInAs(MEMBER, mei);
      fake.trouble.set(what, "fails");
      fake.trouble.set("board", "fails");
      const page = await open("/staff");
      await atTheDesk();
      expect(page.url()).toBe("/staff");
      expect(fake.session).not.toBeNull();
    },
  );

  it("say who is signed in, and as what", async () => {
    signedInAs(MEMBER, makeAccount({ roles: ["admin", "staff"] }));
    await open("/staff");
    await atTheDesk();
    const who = screen.getByTestId("staff-account");
    expect(within(who).getByText(EMAIL)).toBeVisible();
    expect(within(who).getByText("Admin · Staff")).toBeVisible();
  });

  it.each([
    ["", undefined],
    [", even without a connection", "fails" as const],
  ])("sign out%s, and stay closed after that", async (_, trouble) => {
    signedInAs(MEMBER, mei);
    const page = await open("/staff");
    await atTheDesk();
    if (trouble) fake.trouble.set("signOut", trouble);
    fireEvent.click(within(screen.getByTestId("staff-account")).getByRole("button"));
    await waitFor(() => expect(page.url()).toBe(LOGIN));
    await settle();
    expect(await screen.findByText("Signed out")).toBeInTheDocument();
    // They left on purpose, so nothing says that something ended.
    expect(screen.queryByRole("alert")).toBeNull();
    expect(fake.session).toBeNull();

    await act(async () => page.back());
    await settle();
    expect(page.url()).toBe(LOGIN);
  });
});

describe("a forgotten password", () => {
  const forgot = async () => {
    tap("Forgot password?");
    await settle();
  };
  const NEUTRAL =
    "If meilin@mochi.com is a staff account, we've emailed it a link to choose a new password.";

  it("needs a username first", async () => {
    await open(LOGIN);
    await forgot();
    expect(await problem()).toHaveTextContent("Enter your username.");
    expect(fake.sendLink).not.toHaveBeenCalled();
  });

  it("sends the link to the café's address, without saying whether there is an account", async () => {
    await open(LOGIN);
    type(username(), "Meilin");
    await forgot();
    expect(fake.sendLink).toHaveBeenCalledWith("meilin@mochi.com", {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    expect(await screen.findByText(NEUTRAL)).toBeVisible();
  });

  // Only an account that exists can have had too many emails, so saying so would give it away.
  it("gives nothing away when that account had too many emails", async () => {
    fake.sendLink.mockResolvedValue({
      error: { code: "over_email_send_rate_limit", status: 429 },
    });
    await open(LOGIN);
    type(username(), "meilin");
    await forgot();
    expect(await screen.findByText(NEUTRAL)).toBeVisible();
  });

  it.each([
    [new AuthRetryableFetchError("Failed to fetch", 0), "No connection."],
    [{ code: "over_request_rate_limit", status: 429 }, "Too many tries."],
    [{ code: "unexpected_failure", status: 500 }, "We couldn't send the link."],
  ])("says when nothing was sent: %s", async (error, says) => {
    fake.sendLink.mockResolvedValue({ error });
    await open(LOGIN);
    type(username(), "meilin");
    await forgot();
    expect(await problem()).toHaveTextContent(says);
  });

  it.each([
    ["staff to their desk", mei, "/staff"],
    ["a customer to their own page", makeAccount(), "/me"],
  ])("leads back after the new password is saved: %s", async (_, account, to) => {
    signedInAs(MEMBER, account);
    const page = await open("/reset-password");
    type(screen.getByLabelText(/^New password/), "new-honey-toast");
    tap("Save password");
    await waitFor(() => expect(page.url()).toBe(to));
    expect(fake.savePassword).toHaveBeenCalledWith({ password: "new-honey-toast" });
  });
});

describe("an on-screen keyboard", () => {
  const view = Object.assign(new EventTarget(), { height: 746, offsetTop: 0, scale: 1 });
  const becomes = (now: Partial<typeof view>) =>
    act(() => {
      Object.assign(view, now);
      view.dispatchEvent(new Event("resize"));
    });
  beforeEach(() => {
    Object.assign(view, { height: 746, offsetTop: 0, scale: 1 });
    vi.stubGlobal("visualViewport", view);
  });
  afterEach(() => vi.unstubAllGlobals());
  const page = () => screen.getByTestId("staff-login");

  it("leaves the page only the room above it, and brings the button into view", async () => {
    await open(LOGIN);
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    act(() => password().focus());
    becomes({ height: 338, offsetTop: 60 });
    expect(page().style.getPropertyValue("--visible-height")).toBe("338px");
    expect(page().style.getPropertyValue("--visible-top")).toBe("60px");
    expect(scrolled.mock.contexts).toContain(screen.getByRole("button", { name: "Sign in" }));

    becomes({ height: 746, offsetTop: 0 });
    expect(page().style.getPropertyValue("--visible-height")).toBe("746px");
  });

  it("is not mistaken for zooming in", async () => {
    await open(LOGIN);
    becomes({ height: 373, offsetTop: 90, scale: 2 });
    expect(page().style.getPropertyValue("--visible-height")).toBe("746px");
    expect(page().style.getPropertyValue("--visible-top")).toBe("0px");
  });
});
