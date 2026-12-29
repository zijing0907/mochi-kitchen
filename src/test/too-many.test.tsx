import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fake, makeTicket, open, rememberBranch, settle, tap, TICKET } from "./app";

vi.mock("@/lib/support-image", async (original) => ({
  ...(await original<object>()),
  compressImage: async (file: Blob) => file,
}));

const refused = (minutes: number) => ({ ok: false, error: "too_many_requests", minutes });
const WORDS =
  "Too many requests in a short time. Please try again in about 7 minutes, or ask our staff.";

beforeEach(() => {
  fake.ticket = makeTicket();
  URL.createObjectURL = () => "blob:photo";
  URL.revokeObjectURL = () => undefined;
});

/** Fills in the pick-up form of a guest and sends it. */
async function order() {
  rememberBranch();
  window.localStorage.setItem(
    "mochi-guest-contact",
    JSON.stringify({ name: "Gina", phone: "+60123456789" }),
  );
  await open("/menu?mode=pickup");
  await screen.findByTestId("branch-name");
  fireEvent.click(
    screen.getByRole("button", { name: /^(Add|加一份) (Honey Milk Toast|蜂蜜牛奶吐司)$/ }),
  );
  fireEvent.click(screen.getByTestId("checkout-button"));
  await screen.findByRole("dialog");
  fireEvent.click(await screen.findByTestId("pay-button"));
}

describe("a guest who is asked to wait", () => {
  it("is told how long when ordering, and keeps the cart", async () => {
    fake.placePickup.mockResolvedValue(refused(7));
    await order();
    expect(await screen.findByText(WORDS)).toBeVisible();
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(window.localStorage.getItem("mochi-cart")).not.toBe("{}");
  });

  it.each([
    [1, "Too many requests in a short time. Please try again in about 1 minute, or ask our staff."],
    [
      300,
      "Too many requests in a short time. Please try again in about 5 hours, or ask our staff.",
    ],
  ])("reads naturally for %s minutes", async (minutes, words) => {
    fake.placePickup.mockResolvedValue(refused(minutes));
    await order();
    expect(await screen.findByText(words)).toBeVisible();
  });

  it("is told in Chinese too", async () => {
    window.localStorage.setItem("mochi-lang", "zh");
    fake.placePickup.mockResolvedValue(refused(7));
    await order();
    expect(
      await screen.findByText("短时间内请求过多，请约 7 分钟后再试，或联系店员。"),
    ).toBeVisible();
  });

  it.each([
    {
      form: "a new enquiry",
      path: "/support/new",
      field: "Describe what happened",
      button: "Send enquiry",
      prepare: () => tap("Something else"),
      calls: fake.sendTicket,
    },
    {
      form: "a message in an enquiry",
      path: `/support/${TICKET}`,
      field: "Add a message…",
      button: "Send",
      calls: fake.sendMessage,
    },
    {
      form: "feedback",
      path: "/feedback",
      field: "Your feedback",
      button: "Send feedback",
      calls: fake.sendFeedback,
    },
  ])("keeps the words of $form", async ({ path, field, button, prepare, calls }) => {
    calls.mockResolvedValue(refused(7));
    await open(path);
    await settle();
    prepare?.();
    fireEvent.change(screen.getByLabelText(field), {
      target: { value: "Are you open on Christmas Day?" },
    });
    tap(button);
    expect(await screen.findByText(WORDS)).toBeVisible();
    expect(screen.getByLabelText(field)).toHaveValue("Are you open on Christmas Day?");
  });

  it("can send the photo again later", async () => {
    fake.uploadPhoto.mockResolvedValue(refused(7));
    await open("/support/new");
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(input, {
      target: { files: [new File(["x"], "toast.jpg", { type: "image/jpeg" })] },
    });
    expect(await screen.findByText(WORDS)).toBeVisible();
    await waitFor(() => expect(fake.uploadPhoto).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("button", { name: /retry|try again/i })).toBeVisible();
  });
});
