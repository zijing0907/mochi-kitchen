import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { fake, makeAccount, MEMBER, open, settle, signedInAs, tap } from "./app";

const WORDS = {
  en: {
    action: "Delete my account and data",
    tick: /I understand/,
    password: "Enter your password to confirm it's you",
  },
  zh: { action: "删除账户和个人资料", tick: /我已了解/, password: "请输入密码以确认是您本人" },
};
type Lang = keyof typeof WORDS;
let lang: Lang = "en";
const sheet = () => within(screen.getByRole("dialog"));
const confirm = () => sheet().getByRole("button", { name: WORDS[lang].action });
const tick = () => fireEvent.click(sheet().getByRole("checkbox", { name: WORDS[lang].tick }));
const type = (password: string) =>
  fireEvent.change(sheet().getByLabelText(WORDS[lang].password), { target: { value: password } });

/** Opens "Delete my account and data" for a member who signed in this way. */
async function openSheet(providers = ["email"], language: Lang = "en") {
  lang = language;
  window.localStorage.setItem("mochi-lang", lang);
  signedInAs(MEMBER, makeAccount());
  Object.assign(fake.session!.user, { app_metadata: { providers } });
  const page = await open("/profile");
  tap(WORDS[lang].action);
  await screen.findByRole("dialog");
  return page;
}

beforeEach(() => {
  fake.eraseProfile.mockResolvedValue("erased");
  fake.signIn.mockResolvedValue({ error: null });
});

describe("deleting an account", () => {
  it("says what is lost and what is kept, and whose account it is", async () => {
    await openSheet();
    const text = screen.getByRole("dialog").textContent;
    for (const word of ["sign-in", "points", "photos", "12 months", "member@example.test"]) {
      expect(text).toContain(word);
    }
  });

  it("needs both the tick and the password", async () => {
    await openSheet();
    expect(confirm()).toBeDisabled();
    tick();
    expect(confirm()).toBeDisabled();
    type("secret-1");
    expect(confirm()).toBeEnabled();
    tick();
    expect(confirm()).toBeDisabled();
  });

  it("does nothing when the password is wrong", async () => {
    fake.signIn.mockResolvedValue({ error: { code: "invalid_credentials" } });
    await openSheet();
    tick();
    type("wrong-1");
    fireEvent.click(confirm());
    expect(
      await screen.findByText("That password isn't right. Nothing was deleted."),
    ).toBeVisible();
    expect(fake.eraseProfile).not.toHaveBeenCalled();
    expect(fake.session).not.toBeNull();
  });

  it("checks the password with the sign-in service, deletes, then signs out", async () => {
    const page = await openSheet();
    tick();
    type("secret-1");
    fireEvent.click(confirm());
    expect(
      await screen.findByText("Your account and personal data have been deleted."),
    ).toBeVisible();
    expect(fake.signIn).toHaveBeenCalledWith({
      email: "member@example.test",
      password: "secret-1",
    });
    expect(fake.eraseProfile).toHaveBeenCalledWith({ data: { confirm: true } });
    // The password goes to the sign-in service only.
    expect(JSON.stringify(fake.eraseProfile.mock.calls)).not.toContain("secret-1");
    await waitFor(() => expect(fake.session).toBeNull());
    await settle();
    expect(page.url()).toBe("/me");
  });

  it.each<[string, string, Lang]>([
    ["unpaid_bill", "You have an unpaid table bill. Please pay at the counter first.", "en"],
    ["unpaid_order", "You have an order waiting for payment. Please pay or cancel it first.", "en"],
    [
      "order_in_progress",
      "You have an order in progress. You can delete your account once it is finished.",
      "en",
    ],
    ["last_admin", "You are the café's only admin. Please make someone else an admin first.", "en"],
    ["failed", "We couldn't delete your account. Please try again.", "en"],
    ["unpaid_bill", "您有未结清的堂食账单，请先到柜台付款。", "zh"],
    ["unpaid_order", "您有待付款的订单，请先付款或取消。", "zh"],
  ])("explains why it cannot: %s, %s", async (answer, words, language) => {
    fake.eraseProfile.mockResolvedValue(answer);
    await openSheet(["email"], language);
    tick();
    type("secret-1");
    fireEvent.click(confirm());
    expect(await screen.findByText(words)).toBeVisible();
    expect(fake.session).not.toBeNull();
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("asks someone without a password to sign in again, and brings them back here", async () => {
    fake.eraseProfile.mockResolvedValue("sign_in_again");
    const page = await openSheet(["google"]);
    expect(sheet().queryByLabelText(WORDS.en.password)).toBeNull();
    tick();
    fireEvent.click(confirm());
    fireEvent.click(await sheet().findByRole("button", { name: "Sign in again" }));
    await waitFor(() => expect(page.url()).toContain("/auth"));
    expect(decodeURIComponent(page.url())).toContain("redirect=/profile");
    expect(fake.signIn).not.toHaveBeenCalled();
    expect(fake.session).toBeNull();
  });
});

describe("an account that was already deleted", () => {
  it("is signed out when it is opened again, and says so", async () => {
    signedInAs(MEMBER, makeAccount());
    fake.joinMember.mockResolvedValue("erased");
    await open("/me");
    await waitFor(() => expect(fake.session).toBeNull());
    expect(
      await screen.findByText("This account was deleted. You are welcome to join again."),
    ).toBeVisible();
    expect(screen.queryByText("Mei Member")).toBeNull();
  });
});
