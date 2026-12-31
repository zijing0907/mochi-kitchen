import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import type { DeviceEvent, DeviceRow, SharedDevice } from "@/lib/device";
import type { StaffMe } from "@/lib/staff";

import {
  ADMIN,
  fake,
  holdTheClock,
  isAtTablet,
  klcc,
  makeDevice,
  open,
  pass,
  ringBell,
  settle,
  staffAt,
  tap,
  ttdi,
  worksAs,
} from "./app";

const DEVICES = "/staff/devices";
const APPROVE = "/staff/device";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const id = (n: number) => `dddddddd-0000-4000-8000-${String(n).padStart(12, "0")}`;
const hana: StaffMe = { ...staffAt([klcc, "manager"]), name: "Hana Lim" };

const rows = () => screen.queryAllByTestId("device-entry");
const names = () => rows().map((row) => row.querySelector(".font-bold")?.textContent);
const row = (name: string) => rows().find((one) => one.textContent?.includes(name))!;
const details = () => within(screen.getByTestId("staff-details"));
const fact = (label: string) =>
  details().getByText(label, { selector: "dt" }).nextElementSibling?.textContent;
const choose = async (name: string) => {
  fireEvent.click(row(name));
  await settle();
};
const tab = (name: RegExp) =>
  within(screen.getByRole("group", { name: "Devices" })).getByRole("button", { name });
const title = () => screen.getByRole("heading", { level: 1 }).textContent;
const event = (n: number, over: Partial<DeviceEvent>): DeviceEvent => ({
  id: n,
  at: Date.now() - n * MINUTE,
  action: "signed_in",
  name: "Mei Lin",
  before: null,
  after: null,
  password: false,
  ...over,
});

const counter = (over: Partial<DeviceRow> = {}) => makeDevice({ id: id(1), ...over });
const kitchen = (over: Partial<DeviceRow> = {}) =>
  makeDevice({
    id: id(2),
    code: "KLC-002",
    name: "KLCC Kitchen",
    kind: "kitchen",
    lockMinutes: null,
    lastSeenAt: Date.now() - 18 * MINUTE,
    ...over,
  });
const old = () =>
  makeDevice({
    id: id(3),
    code: "KLC-003",
    name: "KLCC Counter 09",
    endedAt: Date.now() - DAY,
    revokedBy: "Mochi Tan",
  });
const elsewhere = () =>
  makeDevice({ id: id(4), code: "TTD-001", name: "TTDI Counter 01", branchId: ttdi.id });

beforeEach(() => {
  fake.branches = [klcc, ttdi];
  fake.devices = [counter(), kitchen(), old(), elsewhere()];
  worksAs(hana);
});

describe("the shared tablets", () => {
  it("lists the branch's, with who is there right now", async () => {
    await open(DEVICES);
    expect(title()).toBe("Device management");
    expect(names()).toEqual(["KLCC Counter 01", "KLCC Kitchen"]);
    expect(row("Counter 01")).toHaveTextContent("Online");
    expect(row("Kitchen")).toHaveTextContent("Offline for 18 min");
    expect(tab(/Authorised/)).toHaveTextContent("2");
    expect(tab(/Revoked/)).toHaveTextContent("1");
    expect(document.body).toHaveTextContent(/1 online.*1 offline/);
    // Where there is room, the first one is open.
    expect(details().getByRole("heading", { level: 2 })).toHaveTextContent("KLCC Counter 01");
  });

  it("shows an admin those of every branch, and says which", async () => {
    worksAs(ADMIN);
    await open(DEVICES);
    expect(names()).toEqual(["KLCC Counter 01", "KLCC Kitchen", "TTDI Counter 01"]);
    expect(row("TTDI Counter")).toHaveTextContent(/TTDI Counter 01.*TTDI.*Online/);
  });

  it("tells all about one of them", async () => {
    await open(DEVICES);
    await choose("Kitchen");
    expect(details().getByRole("heading", { level: 2 })).toHaveTextContent("KLCC Kitchen");
    expect(screen.getByTestId("staff-details")).toHaveTextContent("iPad, KLCC");
    expect(details().getByRole("status")).toHaveTextContent(/Offline.*Last seen 11:42 AM/);
    expect(fact("Device ID")).toBe("KLC-002");
    expect(fact("Auto-lock")).toBe("Off");
    expect(fact("Authorised by")).toBe("Hana Lim");
    expect(fact("Authorised on")).toBe("14 Jun 2026");
  });

  it("goes offline by itself once it has been silent, by the server's clock", async () => {
    holdTheClock();
    fake.clockAhead = 10 * MINUTE;
    fake.devices = [counter({ lastSeenAt: Date.now() + 10 * MINUTE })];
    await open(DEVICES);
    expect(row("Counter 01")).toHaveTextContent("Online");
    await pass(3 * MINUTE);
    expect(row("Counter 01")).toHaveTextContent("Offline for 3 min");
  });

  it("looks again by itself, since nobody says when one falls silent", async () => {
    holdTheClock();
    await open(DEVICES);
    fake.devices = [counter(), kitchen({ lastSeenAt: Date.now() + MINUTE })];
    await pass(50_000);
    expect(row("Kitchen")).toHaveTextContent("Online");
  });

  it("can be searched by name and number, and filtered", async () => {
    await open(DEVICES);
    const search = (value: string) =>
      fireEvent.change(screen.getByRole("searchbox"), { target: { value } });
    search("kitch");
    expect(names()).toEqual(["KLCC Kitchen"]);
    search("klc-001");
    expect(names()).toEqual(["KLCC Counter 01"]);
    search("nothing");
    expect(names()).toEqual([]);
    tap("Clear filters");
    expect(names()).toHaveLength(2);

    const filter = async (choice: string) => {
      fireEvent.keyDown(screen.getByRole("button", { name: "Filter devices" }), { key: "Enter" });
      fireEvent.click(await screen.findByRole("menuitemradio", { name: choice }));
      await settle();
    };
    await filter("Offline");
    expect(names()).toEqual(["KLCC Kitchen"]);
    await filter("Any status");
    await filter("Counter");
    expect(names()).toEqual(["KLCC Counter 01"]);
  });

  it("keeps those that were revoked, with who did it", async () => {
    const app = await open(DEVICES);
    fireEvent.click(tab(/Revoked/));
    await settle();
    expect(app.url()).toBe(`${DEVICES}?tab=revoked`);
    expect(names()).toEqual(["KLCC Counter 09"]);
    expect(fact("Revoked by")).toBe("Mochi Tan");
    expect(fact("Revoked on")).toBe("14 Jun 2026");
    // There is nothing left to do with it.
    expect(details().queryByRole("button", { name: /Revoke|Rename/ })).toBeNull();
  });

  it("says when nobody took it back, but nobody used it either", async () => {
    fake.devices = [{ ...old(), revokedBy: null, unused: true }];
    await open(`${DEVICES}?tab=revoked`);
    expect(fact("Revoked by")).toBe("Not used for too long");
  });

  it.each([
    ["a cashier", staffAt([klcc, "cashier"])],
    ["the kitchen", staffAt([klcc, "kitchen"])],
  ])("is no page for %s", async (_, me) => {
    worksAs(me);
    await open(DEVICES);
    expect(document.body).toHaveTextContent("This page isn't part of your role at this branch.");
    expect(fake.asked.get("devices")).toBeUndefined();
  });

  it("says when it cannot be loaded, and tries again", async () => {
    fake.trouble.set("devices", "fails");
    await open(DEVICES);
    expect(document.body).toHaveTextContent("Mochi couldn't load the devices. Please try again.");
    fake.trouble.delete("devices");
    tap(/Try again|Retry/);
    await settle();
    expect(names()).toHaveLength(2);
  });
});

describe("what happened at a tablet", () => {
  beforeEach(() => {
    fake.deviceHistory.set(id(1), [
      event(1, { action: "staff_switched", name: "Arif", before: "Mei Lin" }),
      event(2, { action: "pin_paused", name: null }),
      event(3, { action: "pin_wrong", name: null }),
      event(4, { action: "signed_in", name: "Hana Lim", password: true }),
      event(5, { action: "device_renamed", before: "Till", after: "KLCC Counter 01" }),
      event(6, { action: "device_authorised", name: null }),
    ]);
  });

  it("shows the last three, and all of it when asked", async () => {
    await open(DEVICES);
    const list = (part: typeof screen | ReturnType<typeof details>) =>
      part.getAllByRole("listitem").map((item: HTMLElement) => item.textContent);
    expect(list(details())).toEqual([
      "Arif took over11:59 AM",
      "PIN sign-in paused after too many wrong PINs11:58 AM",
      "Wrong PIN entered11:57 AM",
    ]);
    fireEvent.click(details().getByRole("button", { name: "View all" }));
    const all = within(await screen.findByRole("dialog"));
    await settle();
    expect(list(all)).toHaveLength(6);
    expect(list(all).slice(3)).toEqual([
      "Hana Lim signed in with a password11:56 AM",
      "Renamed to KLCC Counter 0111:55 AM",
      "Someone who left authorised this device11:54 AM",
    ]);
  });

  it("begins with going offline while it is, which it cannot say itself", async () => {
    fake.devices = [kitchen()];
    await open(DEVICES);
    expect(details().getAllByRole("listitem")[0]).toHaveTextContent("Device went offline11:42 AM");
  });
});

describe("taking one back", () => {
  const ask = async () => {
    fireEvent.click(details().getByRole("button", { name: "Revoke access" }));
    return within(await screen.findByRole("alertdialog"));
  };

  it("asks first, and does nothing when they change their mind", async () => {
    await open(DEVICES);
    const box = await ask();
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      /KLCC Counter 01.*Staff can't use this device.*Order and activity history is kept/,
    );
    fireEvent.click(box.getByRole("button", { name: "Cancel" }));
    await settle();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(fake.revokeDevice).not.toHaveBeenCalled();
  });

  it("takes it back, and shows the others", async () => {
    fake.revokeDevice.mockImplementation(async () => {
      fake.devices = [counter({ endedAt: Date.now(), revokedBy: "Hana Lim" }), kitchen()];
      return "revoked";
    });
    await open(DEVICES);
    const box = await ask();
    fireEvent.click(box.getByRole("button", { name: "Revoke access" }));
    await settle();
    expect(fake.revokeDevice).toHaveBeenCalledExactlyOnceWith({ data: { deviceId: id(1) } });
    expect(await screen.findByText("Access to KLCC Counter 01 revoked")).toBeVisible();
    await waitFor(() => expect(names()).toEqual(["KLCC Kitchen"]));
    expect(tab(/Revoked/)).toHaveTextContent("1");
  });

  it("says what it means for one that is offline", async () => {
    await open(DEVICES);
    await choose("Kitchen");
    await ask();
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "Access ends now. The device signs out when it reconnects.",
    );
  });

  it.each([
    ["already", "This device was revoked already."],
    ["forbidden", "Your role doesn't allow this."],
    ["failed", "That didn't work. Please try again."],
  ])("says so when the server says %s", async (answer, says) => {
    fake.revokeDevice.mockResolvedValue(answer);
    await open(DEVICES);
    const box = await ask();
    fireEvent.click(box.getByRole("button", { name: "Revoke access" }));
    expect(await screen.findByText(says)).toBeVisible();
  });

  it("can be the one they are using, which ends it there and then", async () => {
    fake.session = null;
    isAtTablet(hana, { id: id(1) });
    fake.revokeDevice.mockImplementation(async () => {
      fake.device = { status: "revoked", name: "KLCC Counter 01", branchId: klcc.id };
      return "revoked";
    });
    const app = await open(DEVICES);
    expect(row("Counter 01")).toHaveTextContent("This device");
    const box = await ask();
    expect(screen.getByRole("alertdialog")).toHaveTextContent("It's the device you're using");
    fireEvent.click(box.getByRole("button", { name: "Revoke access" }));
    await waitFor(() => expect(app.url()).toBe("/staff/lock"));
    await settle();
    expect(title()).toBe("Device access revoked");
    expect(document.body).not.toHaveTextContent("Hana Lim");
  });
});

describe("its name", () => {
  const rename = async (name: string) => {
    fireEvent.click(details().getByRole("button", { name: "Rename device" }));
    const box = within(await screen.findByRole("dialog"));
    fireEvent.change(box.getByLabelText("Device name"), { target: { value: name } });
    fireEvent.click(box.getByRole("button", { name: "Save name" }));
    await settle();
  };

  it("can be changed", async () => {
    fake.renameDevice.mockImplementation(async ({ data }: { data: { name: string } }) => {
      fake.devices = [counter({ name: data.name })];
      return "saved";
    });
    await open(DEVICES);
    await rename("  Front till ");
    expect(fake.renameDevice).toHaveBeenCalledExactlyOnceWith({
      data: { deviceId: id(1), name: "Front till" },
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(names()).toEqual(["Front till"]));
  });

  it("must be its own, and not empty", async () => {
    fake.renameDevice.mockResolvedValue("name_taken");
    await open(DEVICES);
    await rename("KLCC Kitchen");
    const says = () => within(screen.getByRole("dialog")).getByRole("alert").textContent;
    expect(says()).toBe("Another device at this branch has this name.");
    fireEvent.change(screen.getByLabelText("Device name"), { target: { value: "  " } });
    tap("Save name");
    expect(says()).toBe("Enter a name for this device.");
    expect(fake.renameDevice).toHaveBeenCalledOnce();
  });
});

describe("approving a tablet", () => {
  const submit = async () => {
    tap("Authorise device");
    await settle();
  };
  const field = () => screen.getByLabelText<HTMLInputElement>("Device name");
  const becomesTablet = () =>
    fake.authorise.mockImplementation(
      async ({
        data,
      }: {
        data: { name: string; kind: SharedDevice["kind"]; branchId: string };
      }) => {
        fake.device = {
          status: "active",
          id: id(9),
          topic: "staff-device:1",
          lockMinutes: data.kind === "kitchen" ? null : 5,
          paused: false,
          desk: null,
          news: null,
          name: data.name,
          kind: data.kind,
          branchId: data.branchId,
        } satisfies SharedDevice;
        return { result: "authorised", id: id(9), name: data.name };
      },
    );

  it("begins in the set-up guide, in somebody's own browser", async () => {
    const app = await open(DEVICES);
    tap("Setup guide");
    const guide = within(await screen.findByRole("dialog"));
    expect(guide.getAllByRole("listitem")).toHaveLength(3);
    fireEvent.click(guide.getByRole("link", { name: /^Authorise this/ }));
    await settle();
    expect(app.url()).toBe(APPROVE);
  });

  it("is not offered at a tablet, which is one already", async () => {
    isAtTablet(hana, { id: id(1) });
    await open(DEVICES);
    tap("Setup guide");
    const guide = within(await screen.findByRole("dialog"));
    expect(guide.queryByRole("link")).toBeNull();
    const app = await open(APPROVE);
    expect(app.url()).toBe(DEVICES);
  });

  it("belongs to a manager's own branch, with a name that is free", async () => {
    becomesTablet();
    const app = await open(APPROVE);
    expect(title()).toBe("Authorise this device");
    expect(field()).toHaveValue("KLCC Counter 02");
    // There is no other branch to pick.
    expect(screen.queryByRole("combobox", { name: "Branch" })).toBeNull();
    expect(screen.getByLabelText("Branch")).toHaveValue("KLCC");
    await submit();
    expect(fake.authorise).toHaveBeenCalledExactlyOnceWith({
      data: {
        branchId: klcc.id,
        name: "KLCC Counter 02",
        kind: "counter",
        model: "other",
        requestId: expect.stringMatching(/^[0-9a-f-]{36}$/) as string,
      },
    });
    // The manager is signed out, and the tablet is locked.
    expect(await screen.findByRole("heading", { name: "This device is ready" })).toBeVisible();
    expect(app.url()).toBe("/staff/lock");
    expect(fake.session).toBeNull();
    expect(document.body).toHaveTextContent(/Authorised by\s*Hana Lim/);
    tap("Go to lock screen");
    expect(title()).toBe("Enter your PIN");
    expect(document.body).not.toHaveTextContent("Hana Lim");
  });

  it("lets an admin pick any branch, and only then goes on", async () => {
    worksAs(ADMIN);
    becomesTablet();
    await open(APPROVE);
    expect(screen.getByRole("button", { name: "Authorise device" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Branch"), { target: { value: ttdi.id } });
    await settle();
    expect(field()).toHaveValue("TTDI Counter 02");
    fireEvent.change(screen.getByLabelText("Used as"), { target: { value: "kitchen" } });
    expect(field()).toHaveValue("TTDI Kitchen display 01");
    expect(document.body).toHaveTextContent("Never locks by itself");
    await submit();
    expect(fake.authorise.mock.calls[0]![0].data).toMatchObject({
      branchId: ttdi.id,
      kind: "kitchen",
    });
  });

  it("offers a manager of two branches only those", async () => {
    worksAs(staffAt([klcc, "manager"], [ttdi, "cashier"]));
    await open(APPROVE);
    expect(screen.getByLabelText("Branch")).toHaveValue("KLCC");
    worksAs(staffAt([klcc, "manager"], [ttdi, "manager"]));
    await open(APPROVE);
    const options = within(screen.getByRole("combobox", { name: "Branch" })).getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(expect.arrayContaining(["KLCC", "TTDI"]));
  });

  it("is not for cashiers", async () => {
    worksAs(staffAt([klcc, "cashier"]));
    await open(APPROVE);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Only managers and admins can authorise a device.",
    );
    expect(screen.queryByRole("button", { name: "Authorise device" })).toBeNull();
  });

  it.each([
    [{ result: "name_taken" }, "Another device at this branch has this name."],
    [{ result: "forbidden" }, "Your role doesn't allow this."],
    [{ result: "failed" }, "That didn't work. Please try again."],
  ])("says what is wrong: %o", async (answer, says) => {
    fake.authorise.mockResolvedValue(answer);
    const app = await open(APPROVE);
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(says);
    expect(app.url()).toBe(APPROVE);
  });

  it("asks once, however often somebody presses", async () => {
    let answer = (_: object) => {};
    fake.authorise.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await open(APPROVE);
    const form = field().closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await settle();
    expect(fake.authorise).toHaveBeenCalledOnce();
    answer({ result: "name_taken" });
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("Another device at this branch");
  });

  it("is the same tablet when only the answer got lost", async () => {
    fake.authorise.mockRejectedValueOnce(new Error("No connection"));
    await open(APPROVE);
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(/No connection/);
    becomesTablet();
    await submit();
    const [first, second] = fake.authorise.mock.calls.map(([{ data }]) => data.requestId);
    expect(second).toBe(first);
  });

  it("comes after the manager's sign-in, where a tablet was taken back", async () => {
    fake.session = null;
    fake.device = { status: "revoked", name: "KLCC Counter 01", branchId: klcc.id };
    fake.signIn.mockImplementation(async () => {
      worksAs(hana);
      act(() => {
        for (const listener of fake.listeners) listener("SIGNED_IN", fake.session);
      });
      return { data: {}, error: null };
    });
    const app = await open("/staff/login?next=device");
    expect(document.body).toHaveTextContent(
      "Sign in with your manager account to authorise this device.",
    );
    fireEvent.change(screen.getByLabelText("Work email"), { target: { value: "hana" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "a password" } });
    tap("Sign in");
    await settle();
    await settle();
    expect(app.url()).toBe(APPROVE);
    expect(title()).toBe("Authorise this device");
  });
});

it("hears at once when another manager approved or revoked one", async () => {
  await open(DEVICES);
  fake.devices = [counter(), kitchen({ endedAt: Date.now(), revokedBy: "Mochi Tan" })];
  await ringBell();
  expect(names()).toEqual(["KLCC Counter 01"]);
});
