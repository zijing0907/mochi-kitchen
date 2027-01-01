import {
  STATIONS,
  UNDO_MS,
  type AtStation,
  type KitchenOrder,
  type KitchenResult,
  type Mark,
} from "@/lib/kitchen";

import { fake } from "./app";

const all = () => fake.kitchen as KitchenOrder[];
export const inKitchen = (id: string) => all().find((order) => order.id === id)!;
export const change = (id: string, over: Partial<KitchenOrder>) => {
  fake.kitchen = all().map((order) => (order.id === id ? { ...order, ...over } : order));
};
export const joins = (...orders: KitchenOrder[]) => {
  fake.kitchen = [...all(), ...orders];
};

type Asked<Data> = { data: Data };
/** Lets the display change these orders the way the database does it. */
export function openKitchen(...orders: KitchenOrder[]): void {
  fake.kitchen = orders;
  const now = () => Date.now() + fake.clockAhead;
  fake.moveOrder.mockImplementation(async ({ data: { id } }: Asked<{ id: string }>) => {
    const order = inKitchen(id);
    if (order.startedAt !== null || order.status === "cancelled") return "changed";
    change(id, { status: "preparing", startedAt: now() });
    return "moved";
  });
  type Ready = { orderId: string; station: AtStation; press: string };
  fake.markReady.mockImplementation(
    async ({ data: { orderId, station, press } }: Asked<Ready>): Promise<KitchenResult> => {
      const { status, startedAt, lines, ready } = inKitchen(orderId);
      if (status !== "preparing" || startedAt === null) return "changed";
      const left = STATIONS.filter(
        (one) =>
          (station === null || one === station) &&
          lines.some((line) => line.station === one) &&
          !ready.some((done) => done.station === one),
      );
      if (left.length === 0) return "changed";
      const at = now();
      change(orderId, {
        ready: [...ready, ...left.map((one) => ({ station: one, press, at, settled: false }))],
      });
      return "done";
    },
  );
  type Undo = { orderId: string; press: string };
  fake.undoReady.mockImplementation(
    async ({ data: { orderId, press } }: Asked<Undo>): Promise<KitchenResult> => {
      const { ready } = inKitchen(orderId);
      if (ready.some((one) => one.press === press && now() - one.at >= UNDO_MS)) return "too_late";
      change(orderId, { ready: ready.filter((one) => one.press !== press) });
      return "done";
    },
  );
  type PutBack = { orderId: string; station: AtStation };
  fake.putBack.mockImplementation(
    async ({ data: { orderId, station } }: Asked<PutBack>): Promise<KitchenResult> => {
      const { status, ready } = inKitchen(orderId);
      if (status !== "ready" && status !== "preparing") return "changed";
      change(orderId, {
        status: "preparing",
        readyAt: null,
        ready: ready.filter((one) => station !== null && one.station !== station),
      });
      return "done";
    },
  );
  fake.crossOff.mockImplementation(
    async ({ data: { marks } }: Asked<{ marks: Mark[] }>): Promise<KitchenResult> => {
      for (const { orderId, key, crossed } of marks)
        change(orderId, {
          lines: inKitchen(orderId).lines.map((line) =>
            line.key === key ? { ...line, crossed } : line,
          ),
        });
      return "done";
    },
  );
  fake.seeNotices.mockImplementation(
    async ({ data: { ids } }: Asked<{ ids: number[] }>): Promise<KitchenResult> => {
      for (const order of all())
        change(order.id, { notices: order.notices.filter(({ id }) => !ids.includes(id)) });
      return "done";
    },
  );
}
