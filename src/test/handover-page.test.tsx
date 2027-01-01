import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { HandoverOrder } from "@/lib/handover";
import { pickupCode } from "@/lib/pickup";

import {
  ADMIN,
  appIsHidden,
  fake,
  holdTheClock,
  klcc,
  open,
  pass,
  ringBell,
  settle,
  staffAt,
  tap,
  ttdi,
  worksAs,
} from "./app";
import { makeFailed, makeHandover, makeRider, makeStep } from "./handover-data";
import { ago, startOver } from "./staff-data";

const PAGE = "/staff/orders/handover";
const MASKED = "012 ••• 6789";
const WHOLE = "012-345 6789";

const rows = () => screen.queryAllByTestId("handover-row");
const numbers = () => rows().map((row) => row.querySelector(".font-extrabold")!.textContent);
const openNow = () =>
  rows()
    .filter((row) => row.getAttribute("aria-current") === "true")
    .map((row) => row.querySelector(".font-extrabold")!.textContent);
const choose = async (number: string) => {
  fireEvent.click(rows().find((row) => row.textContent.includes(number))!);
  await settle();
};
const details = () => within(screen.getByTestId("staff-details"));
const button = (name: string | RegExp) => details().getByRole("button", { name });
const press = async (name: string | RegExp) => {
  fireEvent.click(button(name));
  await settle();
};
const state = () => details().getByTestId("handover-state").textContent;
const banners = () =>
  details()
    .queryAllByTestId("handover-banner")
    .map((one) => one.textContent);
const question = () => within(screen.getByRole("alertdialog"));
const answer = async (name: string) => {
  fireEvent.click(question().getByRole("button", { name }));
  await settle();
};
const findPanel = () => within(screen.getByTestId("find-panel"));
const typed = () => findPanel().getByTestId("pickup-number").getAttribute("aria-label");
const typeDigits = async (digits: string) => {
  for (const digit of digits) fireEvent.click(findPanel().getByRole("button", { name: digit }));
  await settle();
};
const openKeypad = async () => {
  tap("Scan QR");
  await settle();
  fireEvent.click(findPanel().getByRole("button", { name: "Enter pickup number" }));
  await settle();
};
const setOrders = (...orders: HandoverOrder[]) => {
  fake.handover = orders;
};
const params = ({ url }: { url: () => string }) =>
  Object.fromEntries(new URL(url(), "https://mochi.test").searchParams);

/** Puts a camera into the tablet, or two, that sees one QR code. Says which of them are on. */
function pointCameraAt(text: string, cameras = ["back"]) {
  fake.qrText = text;
  const on = new Set<string>();
  const asked: unknown[] = [];
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: async ({ video }: { video: { deviceId?: { exact: string } } }) => {
        asked.push(video);
        const id = video.deviceId?.exact ?? cameras[0]!;
        on.add(id);
        const track = { stop: () => on.delete(id), getSettings: () => ({ deviceId: id }) };
        return { getTracks: () => [track], getVideoTracks: () => [track] };
      },
      enumerateDevices: async () =>
        cameras.map((deviceId) => ({ kind: "videoinput", deviceId, label: deviceId })),
    },
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockReturnValue(4);
  vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(480);
  vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(480);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: () => {},
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  } as never);
  return { on: () => [...on], asked };
}
const noCamera = (name: string) =>
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: async () => {
        throw new DOMException("No", name);
      },
    },
  });
/** The browser notices that it lost its connection, or that it is back. */
const isOnline = (online: boolean) => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  act(() => void window.dispatchEvent(new Event(online ? "online" : "offline")));
};
const openScanner = async () => {
  tap("Scan QR");
  await settle();
};

beforeEach(() => {
  startOver();
  fake.branches = [klcc, ttdi];
  worksAs(staffAt([klcc, "cashier"]));
});
afterEach(() => {
  isOnline(true);
  Reflect.deleteProperty(navigator, "mediaDevices");
});

describe("the list", () => {
  const busy = () => {
    const orders = {
      late: makeHandover({ pickupNo: "P052", readyAt: ago(18), name: "Aina Yusof" }),
      ready: makeHandover({ pickupNo: "P053", readyAt: ago(3) }),
      making: makeHandover({ pickupNo: "P054", status: "preparing" }),
      out: makeHandover({
        mode: "delivery",
        orderNo: "260615-0043",
        status: "on_the_way",
        rider: makeRider({ arrivedAt: ago(9), handedAt: ago(8), doorAt: ago(-12) }),
      }),
      later: makeHandover({
        pickupNo: "P055",
        status: "scheduled",
        collectAt: ago(-120),
        prepStartAt: ago(-105),
      }),
    };
    setOrders(...Object.values(orders));
    return orders;
  };

  it("shows each group with something in it, and opens what waits longest", async () => {
    const { late } = busy();
    const page = await open(PAGE);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Pickup & delivery");
    expect(
      within(screen.getByTestId("handover-list"))
        .getAllByRole("heading")
        .map((one) => one.textContent),
    ).toEqual(["Ready 2", "In the kitchen 1", "Out for delivery 1", "Scheduled 1"]);
    expect(rows().map((row) => row.textContent)).toEqual([
      "P052Aina YusofWaiting 18 min",
      "P053Marcus LeeWaiting 3 min",
      "P054Marcus LeeOrdered 11:50 AM",
      "#0043Marcus LeeAbout 12:12 PM",
      expect.stringMatching(/^P055Marcus LeeFor .*2:00 PM$/),
    ]);
    expect(openNow()).toEqual(["P052"]);
    expect(page.url()).toBe(`${PAGE}?at=${late.id}`);
  });

  it("narrows down to pickups or deliveries, with how many there are of each", async () => {
    busy();
    const page = await open(PAGE);
    const tabs = within(screen.getByRole("group", { name: "Pickup & delivery" }));
    expect(tabs.getAllByRole("button").map((tab) => tab.textContent)).toEqual([
      "All 5",
      "Pickup 4",
      "Delivery 1",
    ]);
    fireEvent.click(tabs.getByRole("button", { name: /^Delivery/ }));
    await settle();
    expect(numbers()).toEqual(["#0043"]);
    expect(params(page)).toMatchObject({ show: "delivery" });
  });

  it("finds a number or a name, and says when there is none", async () => {
    busy();
    await open(PAGE);
    const search = screen.getByRole("searchbox", { name: "Search order or name" });
    fireEvent.change(search, { target: { value: "aina" } });
    expect(numbers()).toEqual(["P052"]);
    fireEvent.change(search, { target: { value: "0043" } });
    expect(numbers()).toEqual(["#0043"]);
    fireEvent.change(search, { target: { value: "nobody" } });
    expect(numbers()).toEqual([]);
    expect(screen.getByText("No orders found.")).toBeVisible();
    tap("Show all orders");
    expect(numbers()).toHaveLength(5);
  });

  it("keeps what is open, searched and shown while others come in", async () => {
    const { ready, ...others } = busy();
    const page = await open(`${PAGE}?show=pickup&q=p05&at=${ready.id}`);
    expect(openNow()).toEqual(["P053"]);
    setOrders(
      makeFailed({}, { orderNo: "260615-0060" }),
      makeHandover({ pickupNo: "P056", readyAt: ago(31) }),
      ready,
      ...Object.values(others),
    );
    await ringBell();
    expect(numbers()).toEqual(["P056", "P052", "P053", "P054", "P055"]);
    expect(openNow()).toEqual(["P053"]);
    expect(params(page)).toEqual({ show: "pickup", q: "p05", at: ready.id });
    expect(screen.getByTestId("handover-count-delivery")).toHaveTextContent("0");
  });

  it("keeps an order open that somebody else finished, with what became of it", async () => {
    const { late, ...others } = busy();
    await open(PAGE);
    const event = { id: 1, kind: "collected", at: ago(0), by: "Hana" } as const;
    setOrders({ ...late, status: "done", events: [event] }, ...Object.values(others));
    await ringBell();
    expect(numbers()).not.toContain("P052");
    const result = within(screen.getByTestId("handover-result"));
    expect(result.getByRole("heading")).toHaveTextContent("P052 collected");
    expect(result.getByText("Hana marked it as collected at 12:00 PM.")).toBeVisible();
    expect(screen.queryByTestId("handover-undo")).toBeNull();
  });

  it("is not for the kitchen", async () => {
    busy();
    worksAs(staffAt([klcc, "kitchen"]));
    await open(PAGE);
    expect(screen.getByText("This page isn't part of your role at this branch.")).toBeVisible();
    expect(fake.asked.get("handover")).toBeUndefined();
  });

  it("asks somebody who sees the whole café where they are", async () => {
    const { ready } = busy();
    worksAs(ADMIN);
    await open(`${PAGE}?at=${ready.id}`);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Which branch are you at?");
    expect(screen.getByText("P053 is at KLCC.")).toBeVisible();
    tap("KLCC");
    await settle();
    expect(openNow()).toEqual(["P053"]);
  });
});

describe("a pickup", () => {
  it("does not show the whole phone number until somebody asks for it", async () => {
    setOrders(makeHandover());
    await open(PAGE);
    expect(details().getByTestId("handover-phone")).toHaveTextContent(MASKED);
    expect(document.body.textContent).not.toContain("345");
    await press("Show number");
    expect(details().getByTestId("handover-phone")).toHaveTextContent(WHOLE);
  });

  it("that is being made says how far it is, and cannot be collected", async () => {
    const line = makeHandover().lines[0]!;
    setOrders(
      makeHandover({
        status: "preparing",
        startedAt: ago(4),
        lines: [
          { ...line, made: true },
          { ...line, key: "curry", dishId: "curry", qty: 1, made: false },
        ],
      }),
    );
    await open(PAGE);
    expect(state()).toBe("Still being made");
    expect(banners().join()).toMatch(/2 of 3 items are done/);
    expect(
      details()
        .getAllByTestId("handover-line")
        .map((one) => one.textContent),
    ).toEqual([
      expect.stringMatching(/^2×Little Bear Latte.*Done$/),
      expect.stringMatching(/^1×Curry Chicken Rice.*Making$/),
    ]);
    expect(button("Not ready yet")).toBeDisabled();
  });

  it("for later says when the kitchen begins", async () => {
    setOrders(makeHandover({ status: "scheduled", collectAt: ago(-60), prepStartAt: ago(-45) }));
    await open(PAGE);
    expect(banners()).toEqual(["The kitchen starts this at 12:45 PM."]);
    expect(button("Not ready yet")).toBeDisabled();
  });

  it("nobody came for asks somebody to call, and keeps that they did", async () => {
    const order = makeHandover({ readyAt: ago(30), name: "Marcus Lee" });
    setOrders(order);
    await open(PAGE);
    expect(state()).toBe("Waiting 30 min");
    expect(banners()).toEqual([
      "Please call Marcus Lee from the shop phone. The order won't be cancelled or refunded automatically.",
    ]);
    // Whoever has to call needs all of it.
    expect(details().getByTestId("handover-phone")).toHaveTextContent(WHOLE);
    const event = { id: 1, kind: "called", at: ago(0), by: "Mei Lin" } as const;
    fake.noteCall.mockImplementation(async () => {
      setOrders({ ...order, events: [event] });
      return "noted";
    });
    await press("I've called");
    expect(fake.noteCall).toHaveBeenCalledExactlyOnceWith({
      data: { orderId: order.id, requestId: expect.any(String) },
    });
    expect(details().getByTestId("handover-events")).toHaveTextContent(
      "Mei Lin called Marcus Lee12:00 PM",
    );
    expect(button("Collected")).toBeEnabled();
  });

  it("is collected at once, which can be undone for a few seconds", async () => {
    const order = makeHandover({ pickupNo: "P052" });
    const other = makeHandover({ pickupNo: "P053", readyAt: ago(1) });
    const step = makeStep("collected");
    setOrders(order, other);
    fake.collectPickup.mockImplementation(async () => {
      setOrders({ ...order, step }, other);
      return { result: "done", step };
    });
    fake.undoHandover.mockImplementation(async () => {
      setOrders(order, other);
      return "undone";
    });
    await open(PAGE);
    expect(details().getByText(/^Ask for the name on the order/)).toBeVisible();
    await press("Collected");
    expect(fake.collectPickup).toHaveBeenCalledExactlyOnceWith({
      data: { orderId: order.id, scan: null, requestId: expect.any(String) },
    });
    expect(numbers()).toEqual(["P053"]);
    expect(screen.getByTestId("handover-count-all")).toHaveTextContent("1");
    expect(screen.getByTestId("handover-result")).toHaveTextContent("P052 collected");
    fireEvent.click(screen.getByTestId("handover-undo"));
    await settle();
    expect(fake.undoHandover).toHaveBeenCalledExactlyOnceWith({ data: { stepId: step.id } });
    expect(numbers()).toEqual(["P052", "P053"]);
    expect(openNow()).toEqual(["P052"]);
  });

  it("can still be undone after the page was opened again, until the time is over", async () => {
    holdTheClock();
    const step = makeStep("collected");
    const order = makeHandover({ pickupNo: "P052", step });
    setOrders(order);
    await open(`${PAGE}?at=${order.id}`);
    expect(screen.getByTestId("handover-undo")).toBeVisible();
    await pass(5_500);
    expect(screen.queryByTestId("handover-undo")).toBeNull();
    expect(screen.getByTestId("handover-result")).toHaveTextContent("P052 collected");
  });

  it("that somebody else collected a moment ago cannot be undone from here", async () => {
    const step = makeStep("collected", { mine: false, by: "Hana" });
    const order = makeHandover({ pickupNo: "P052", step });
    setOrders(order);
    await open(`${PAGE}?at=${order.id}`);
    expect(screen.getByTestId("handover-result")).toHaveTextContent(
      "Hana marked it as collected at 12:00 PM.",
    );
    expect(screen.queryByTestId("handover-undo")).toBeNull();
  });

  it("that another tablet was faster with says who it was, when and where", async () => {
    setOrders(makeHandover({ pickupNo: "P052" }));
    fake.collectPickup.mockResolvedValue({
      result: "already",
      by: "Hana",
      at: ago(1),
      device: "KLCC Counter 02",
      rider: null,
    });
    await open(PAGE);
    await press("Collected");
    expect(question().getByRole("heading")).toHaveTextContent("P052 was already collected");
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "Hana marked it as collected at 11:59 AM on KLCC Counter 02. Don't hand over another order.",
    );
    await answer("Close");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("is sent once more with the same id when its answer got lost", async () => {
    setOrders(makeHandover());
    await open(PAGE);
    fake.collectPickup.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await press("Collected");
    expect(
      await screen.findByText("No answer from the server. Try again: nothing is done twice."),
    ).toBeInTheDocument();
    await press("Collected");
    const [first, second] = fake.collectPickup.mock.calls.map((call) => call[0].data.requestId);
    expect(second).toBe(first);
  });
});

describe("finding one by its number", () => {
  it("looks for it after the third digit, and never says that a QR code matched", async () => {
    const first = makeHandover({ pickupNo: "P001", readyAt: ago(9) });
    const meant = makeHandover({ pickupNo: "P007", name: "Aina Yusof" });
    setOrders(first, meant);
    fake.findPickup.mockResolvedValue({ result: "found", number: "P007", orderId: meant.id });
    await open(PAGE);
    await openKeypad();
    expect(
      findPanel()
        .getAllByRole("button")
        .map((one) => one.getAttribute("aria-label") ?? one.textContent),
    ).toEqual(["Close", ..."123456789", "Clear", "0", "Delete the last digit"]);
    await typeDigits("00");
    expect(typed()).toBe("P00");
    expect(fake.findPickup).not.toHaveBeenCalled();
    await typeDigits("7");
    expect(fake.findPickup).toHaveBeenCalledExactlyOnceWith({
      data: { branchId: klcc.id, requestId: expect.any(String), number: "007", orderId: null },
    });
    expect(screen.queryByTestId("find-panel")).toBeNull();
    expect(openNow()).toEqual(["P007"]);
    expect(banners()).toEqual([]);
    expect(details().getByText(/^Ask for the name on the order/)).toBeVisible();
    await press("Collected");
    expect(fake.collectPickup.mock.calls[0]![0].data.scan).toBeNull();
  });

  it("says right there that there is none, and goes on with the next digit", async () => {
    setOrders(makeHandover());
    await open(PAGE);
    await openKeypad();
    await typeDigits("999");
    expect(findPanel().getByRole("alert")).toHaveTextContent(
      "No order P999 today. Check the number again.",
    );
    expect(typed()).toBe("P999");
    // The last digit alone can be put right.
    fireEvent.click(findPanel().getByRole("button", { name: "Delete the last digit" }));
    expect(typed()).toBe("P99");
    expect(findPanel().queryByRole("alert")).toBeNull();
    await typeDigits("8");
    expect(fake.findPickup).toHaveBeenCalledTimes(2);
    expect(typed()).toBe("P998");
    await typeDigits("1");
    expect(typed()).toBe("P1");
    fireEvent.click(findPanel().getByRole("button", { name: "Clear" }));
    expect(typed()).toBe("P");
  });

  it("takes the keys of a keyboard too, but not what is typed into the search", async () => {
    setOrders(makeHandover());
    await open(PAGE);
    await openKeypad();
    for (const key of ["0", "4", "Backspace", "5"]) fireEvent.keyDown(document.body, { key });
    expect(typed()).toBe("P05");
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "2" });
    expect(typed()).toBe("P05");
    fireEvent.keyDown(document.body, { key: "2" });
    await settle();
    expect(fake.findPickup.mock.calls[0]![0].data.number).toBe("052");
  });

  it("does not ask twice while it waits for an answer", async () => {
    setOrders(makeHandover());
    let say = (_: unknown) => {};
    fake.findPickup.mockImplementation(() => new Promise((resolve) => (say = resolve)));
    await open(PAGE);
    await openKeypad();
    await typeDigits("0071");
    expect(typed()).toBe("P007");
    expect(fake.findPickup).toHaveBeenCalledTimes(1);
    say({ result: "none" });
    await settle();
    expect(findPanel().getByRole("alert")).toBeVisible();
  });

  it.each([
    [
      "is another branch's",
      { result: "elsewhere", number: "P052", branchId: ttdi.id },
      "This order is for TTDI",
      "The customer needs to collect P052 from the TTDI branch. It isn't being made here.",
    ],
    [
      "was collected already",
      { result: "collected", number: "P052", by: "Hana", at: null, device: null, rider: null },
      "P052 was already collected",
      "Hana marked it as collected at 11:55 AM.",
    ],
    [
      "was cancelled",
      { result: "cancelled", number: "P052" },
      "P052 was cancelled",
      "Don't hand anything over for it.",
    ],
  ])("says when it %s, and looks for another one", async (_, found, title, note) => {
    setOrders(makeHandover());
    fake.findPickup.mockResolvedValue("at" in found ? { ...found, at: ago(5) } : found);
    await open(PAGE);
    await openKeypad();
    await typeDigits("052");
    expect(question().getByRole("heading")).toHaveTextContent(title);
    expect(screen.getByRole("alertdialog")).toHaveTextContent(note);
    await answer("Enter another number");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(typed()).toBe("P");
    expect(fake.collectPickup).not.toHaveBeenCalled();
  });
});

describe("finding one by its QR code", () => {
  it("opens the order the server found, hands nothing over, and proves the code later", async () => {
    const first = makeHandover({ pickupNo: "P001", readyAt: ago(9) });
    const meant = makeHandover({ pickupNo: "P007" });
    setOrders(first, meant);
    fake.findPickup.mockResolvedValue({ result: "found", number: "P007", orderId: meant.id });
    const camera = pointCameraAt(pickupCode(meant.id));
    await open(PAGE);
    await openScanner();
    await waitFor(() => expect(openNow()).toEqual(["P007"]));
    expect(fake.findPickup).toHaveBeenCalledExactlyOnceWith({
      data: {
        branchId: klcc.id,
        requestId: expect.any(String),
        number: null,
        orderId: meant.id,
      },
    });
    expect(camera.on()).toEqual([]);
    expect(banners()).toEqual(["QR code matched"]);
    expect(details().getByText("Check the items before you hand them over.")).toBeVisible();
    expect(fake.collectPickup).not.toHaveBeenCalled();
    await press("Collected");
    expect(fake.collectPickup.mock.calls[0]![0].data).toMatchObject({
      orderId: meant.id,
      scan: fake.findPickup.mock.calls[0]![0].data.requestId,
    });
  });

  it("that is not ready yet says so, and still cannot be collected", async () => {
    const order = makeHandover({ status: "preparing" });
    setOrders(order);
    fake.findPickup.mockResolvedValue({ result: "found", number: "P001", orderId: order.id });
    pointCameraAt(pickupCode(order.id));
    await open(PAGE);
    await openScanner();
    await waitFor(() => expect(banners()[0]).toBe("QR code matched"));
    expect(button("Not ready yet")).toBeDisabled();
  });

  it("does not ask the server about a code that is no pickup's", async () => {
    setOrders(makeHandover());
    pointCameraAt("https://example.test/menu");
    await open(PAGE);
    await openScanner();
    expect(await findPanel().findByRole("alert")).toHaveTextContent(
      "That isn't a pickup QR code. Ask for the one on the customer's order.",
    );
    expect(fake.findPickup).not.toHaveBeenCalled();
  });

  it("asks once about a code it goes on seeing, and again after Scan again", async () => {
    setOrders(makeHandover());
    fake.findPickup.mockResolvedValue({ result: "elsewhere", number: "P052", branchId: ttdi.id });
    pointCameraAt(pickupCode(ttdi.id));
    await open(PAGE);
    await openScanner();
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("This order is for TTDI");
    await settle();
    expect(fake.findPickup).toHaveBeenCalledTimes(1);
    await answer("Scan again");
    await waitFor(() => expect(fake.findPickup).toHaveBeenCalledTimes(2));
  });

  it("lets go of the camera when it is closed, when nobody looks, and when the page is left", async () => {
    setOrders(makeHandover());
    const camera = pointCameraAt("");
    await open(PAGE);
    await openScanner();
    await waitFor(() => expect(camera.on()).toEqual(["back"]));
    await appIsHidden(true);
    expect(camera.on()).toEqual([]);
    await appIsHidden(false);
    await waitFor(() => expect(camera.on()).toEqual(["back"]));
    fireEvent.click(findPanel().getByRole("button", { name: "Close" }));
    await settle();
    expect(camera.on()).toEqual([]);
    await openScanner();
    await waitFor(() => expect(camera.on()).toEqual(["back"]));
    await open("/staff");
    expect(camera.on()).toEqual([]);
  });

  it("changes to the other camera, and remembers it", async () => {
    setOrders(makeHandover());
    const camera = pointCameraAt("", ["back", "front"]);
    await open(PAGE);
    await openScanner();
    expect(camera.asked).toEqual([{ facingMode: "environment" }]);
    fireEvent.click(await findPanel().findByRole("button", { name: "Switch camera" }));
    await waitFor(() => expect(camera.on()).toEqual(["front"]));
    fireEvent.click(findPanel().getByRole("button", { name: "Close" }));
    await openScanner();
    await waitFor(() => expect(camera.on()).toEqual(["front"]));
  });

  it.each([
    ["nobody allowed it", "NotAllowedError", "The camera is turned off"],
    ["there is none", "NotFoundError", "No camera found"],
  ])("offers the number when %s", async (_, error, title) => {
    setOrders(makeHandover());
    noCamera(error);
    await open(PAGE);
    await openScanner();
    expect(await findPanel().findByTestId("camera-off")).toHaveTextContent(title);
    fireEvent.click(findPanel().getByRole("button", { name: "Enter pickup number" }));
    expect(typed()).toBe("P");
  });

  it("says what helps when it cannot read anything for a while", async () => {
    setOrders(makeHandover());
    pointCameraAt("");
    await open(PAGE);
    await openScanner();
    await waitFor(() =>
      expect(findPanel().getByTestId("scan-state")).toHaveTextContent("Scanning…"),
    );
    expect(findPanel().queryByRole("alert")).toBeNull();
    fireEvent.click(findPanel().getByRole("button", { name: "Close" }));
    holdTheClock();
    await openScanner();
    await pass(8_500);
    expect(findPanel().getByTestId("scan-state")).toHaveTextContent("Still scanning…");
    expect(findPanel().getByRole("alert")).toHaveTextContent(
      "Ask the customer to turn up their screen brightness, or enter the pickup number.",
    );
  });
});

describe("without a connection", () => {
  it("shows what it knows, and hands nothing over until the server answered again", async () => {
    holdTheClock();
    setOrders(makeHandover({ pickupNo: "P052" }));
    await open(PAGE);
    isOnline(false);
    await settle();
    expect(numbers()).toEqual(["P052"]);
    expect(banners()).toEqual([
      "No connection since 12:00 PM. Another tablet may have handed this over already, so wait until you're back online.",
    ]);
    expect(button("Collected")).toBeDisabled();
    await openKeypad();
    await typeDigits("052");
    expect(typed()).toBe("P");
    expect(fake.findPickup).not.toHaveBeenCalled();
    fireEvent.click(findPanel().getByRole("button", { name: "Close" }));
    await pass(1_000);
    let say = () => {};
    const asked = fake.asked.get("handover")!;
    fake.late.set("handover", new Promise<void>((resolve) => (say = resolve)));
    isOnline(true);
    await settle();
    expect(button("Collected")).toBeDisabled();
    say();
    await settle();
    expect(fake.asked.get("handover")).toBeGreaterThan(asked);
    expect(banners()).toEqual([]);
    expect(button("Collected")).toBeEnabled();
  });
});

it("speaks Chinese too", async () => {
  window.localStorage.setItem("mochi-lang", "zh");
  setOrders(
    makeHandover({ pickupNo: "P052", readyAt: ago(31), name: "林美" }),
    makeHandover({ pickupNo: "P053", status: "preparing" }),
  );
  await open(PAGE);
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("自取与外送");
  expect(rows()[0]).toHaveTextContent("P052林美等待 31 分钟");
  expect(button("已取餐")).toBeEnabled();
  expect(screen.getByTestId("staff-details").textContent).not.toMatch(/[a-z]{4,}/);
});
