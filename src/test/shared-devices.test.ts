import { describe, expect, it } from "vitest";

import {
  matchesDevice,
  NO_DEVICE_FILTER,
  toDevices,
} from "@/components/staff/devices/device-entries";
import {
  freeName,
  isOnline,
  MAX_DEVICE_NAME,
  modelOf,
  ONLINE_MS,
  type DeviceRow,
} from "@/lib/device";
import { isPersonalPin, isWeakPin, pinCode } from "@/lib/pins.server";

describe("a PIN that many people would choose", () => {
  it.each([
    ["the same digit", ["000000", "111111", "999999"]],
    ["two digits", ["121212", "112211", "100000", "777778"]],
    ["counting", ["123456", "654321", "456789", "987654", "890123", "135791", "024680"]],
    ["the same three twice", ["482482", "709709"]],
    ["forwards and back", ["482284", "123321"]],
    ["pairs", ["448822", "113355"]],
    ["counting in twos", ["101112", "102030", "121110"]],
    ["lines on the keypad", ["123789", "147258", "159357", "741963"]],
  ])("is refused: %s", (_, pins) => {
    expect(pins.filter((pin) => !isWeakPin(pin))).toEqual([]);
  });

  it("lets others through", () => {
    for (const pin of ["470291", "583014", "926038", "718394", "602847"]) {
      expect(isWeakPin(pin), pin).toBe(false);
    }
  });

  it("leaves most of them to choose from", () => {
    let weak = 0;
    for (let n = 0; n < 1_000_000; n += 7) if (isWeakPin(String(n).padStart(6, "0"))) weak++;
    expect(weak / (1_000_000 / 7)).toBeLessThan(0.15);
  });
});

it("is no good when colleagues know it: their own birthday, or the end of their phone number", () => {
  const hana = { dob: "1998-06-14", phone: "+60 12-347 0291" };
  for (const pin of ["140698", "061498", "980614", "061998", "199806", "470291"]) {
    expect(isPersonalPin(pin, hana), pin).toBe(true);
  }
  expect(isPersonalPin("140699", hana)).toBe(false);
  expect(isPersonalPin("470291", { dob: null, phone: null })).toBe(false);
  expect(isPersonalPin("", { dob: null, phone: "" })).toBe(false);
});

describe("what is stored of a PIN", () => {
  it("is always the same for the same PIN, and tells nothing without the server's secret", () => {
    const code = pinCode("470291", "secret");
    expect(code).toBe(pinCode("470291", "secret"));
    expect(code).toMatch(/^[0-9a-f]{64}$/);
    expect(code).not.toContain("470291");
    expect(code).not.toBe(pinCode("470292", "secret"));
    expect(code).not.toBe(pinCode("470291", "another secret"));
  });
});

const row = (over: Partial<DeviceRow> = {}): DeviceRow => ({
  id: "1",
  code: "KLC-001",
  branchId: "klcc",
  name: "KLCC Counter 01",
  kind: "counter",
  model: "ipad",
  lockMinutes: 5,
  authorisedBy: null,
  authorisedAt: 0,
  lastSeenAt: null,
  endedAt: null,
  revokedBy: null,
  unused: false,
  ...over,
});

describe("being online", () => {
  it("lasts for a little longer than two missed signals", () => {
    expect(isOnline(row({ lastSeenAt: 1_000 }), 1_000)).toBe(true);
    expect(isOnline(row({ lastSeenAt: 1_000 }), 999 + ONLINE_MS)).toBe(true);
    expect(isOnline(row({ lastSeenAt: 1_000 }), 1_000 + ONLINE_MS)).toBe(false);
  });
  it("is nothing for one that never said anything, or was taken back", () => {
    expect(isOnline(row(), 1_000)).toBe(false);
    expect(isOnline(row({ lastSeenAt: 1_000, endedAt: 1_000 }), 1_000)).toBe(false);
  });
});

describe("the name that is suggested", () => {
  it("has the first number that is free, however the others are written", () => {
    expect(freeName("KLCC Counter", [])).toBe("KLCC Counter 01");
    expect(freeName("KLCC Counter", ["klcc counter 01", "KLCC COUNTER 03"])).toBe(
      "KLCC Counter 02",
    );
  });
  it("is never too long", () => {
    expect(freeName("x".repeat(60), []).length).toBeLessThanOrEqual(MAX_DEVICE_NAME);
  });
});

it("tells tablets, phones and computers apart", () => {
  const like = (userAgent: string, maxTouchPoints = 0) => modelOf({ userAgent, maxTouchPoints });
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605";
  // An iPad says that it is a Mac.
  expect(like(mac, 5)).toBe("ipad");
  expect(like(mac)).toBe("computer");
  expect(like("Mozilla/5.0 (iPad; CPU OS 12_2 like Mac OS X)")).toBe("ipad");
  expect(like("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5)).toBe("phone");
  expect(like("Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/140 Mobile Safari", 5)).toBe(
    "phone",
  );
  expect(like("Mozilla/5.0 (Linux; Android 15; SM-X710) Chrome/140 Safari", 5)).toBe("android");
  expect(like("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("computer");
  expect(like("Something else")).toBe("other");
});

describe("the list of tablets", () => {
  const list = toDevices(
    {
      at: 0,
      here: "2",
      lockMinutes: 5,
      devices: [
        row({ id: "1", endedAt: 5 }),
        row({ id: "2", lastSeenAt: 600_000, name: "KLCC Kitchen", kind: "kitchen" }),
        row({ id: "3", endedAt: 9 }),
        row({ id: "4", lastSeenAt: 0, code: "KLC-004" }),
      ],
    },
    600_000,
  );
  const ids = (devices: typeof list) => devices.map((one) => one.id);

  it("has those that work first, then the others, the last one taken back on top", () => {
    expect(ids(list)).toEqual(["2", "4", "3", "1"]);
    expect(list.map((one) => one.here)).toEqual([true, false, false, false]);
    expect(list.map((one) => one.silentFor)).toEqual([0, 10, null, null]);
  });

  it("can be narrowed down", () => {
    const found = (filter: Partial<typeof NO_DEVICE_FILTER>) =>
      ids(list.filter((one) => matchesDevice(one, { ...NO_DEVICE_FILTER, ...filter })));
    expect(found({})).toHaveLength(4);
    expect(found({ text: "  KITCHEN klcc" })).toEqual(["2"]);
    expect(found({ text: "004" })).toEqual(["4"]);
    expect(found({ kind: "kitchen" })).toEqual(["2"]);
    // One that was taken back is neither online nor offline.
    expect(found({ status: "online" })).toEqual(["2", "3", "1"]);
    expect(found({ status: "offline" })).toEqual(["4", "3", "1"]);
  });
});
