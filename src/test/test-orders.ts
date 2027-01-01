import { db, must } from "./people";

// Orders for the database tests, placed with the same database functions the app's server uses.
export type Owner = { member?: string; guest?: string };
const NONE = null as unknown as string;
const lines = (price: number) => [
  {
    dishId: "latte",
    name: { en: "Latte", zh: "拿铁" },
    qty: 1,
    price,
    options: [],
    base: price,
    cat: "coffee",
    top: 0,
  },
];
/** Far from the real branches and from each other: deliveries go to the nearest branch. */
export const PLACES = {
  numbers: { lat: 5.2, lng: 103.1 },
  phone: { lat: 1.6, lng: 104.2 },
  link: { lat: 6.4, lng: 100.3 },
  menu: { lat: 4.6, lng: 101.1 },
  bell: { lat: 2.2, lng: 102.2 },
  overview: { lat: 3.9, lng: 103.3 },
  counter: { lat: 7.2, lng: 104.8 },
};
type Place = (typeof PLACES)["phone"];
/** Noon tomorrow in Malaysia, so the tests pass whatever the time is now. */
export const tomorrowNoon = () =>
  (Math.floor((Date.now() + 8 * 3.6e6) / 8.64e7) + 1) * 8.64e7 + 4 * 3.6e6;

/** A branch of the tests' own, open day and night. */
export async function openBranch(place: Place): Promise<string> {
  const branch = {
    code: `test-${crypto.randomUUID().slice(0, 8)}`,
    name_en: "Test branch",
    name_zh: "测试门店",
    address_en: "1 Test Road",
    address_zh: "测试路 1 号",
    ...place,
    opens_at: "00:00",
    closes_at: "23:59",
    prep_minutes: 5,
  };
  return must(await db().from("branches").insert(branch).select("id").single()).id;
}
/** After the orders are gone. */
export async function removeBranch(id: string): Promise<void> {
  must(await db().from("pickup_counters").delete().eq("branch_id", id).select());
  must(await db().from("branches").delete().eq("id", id).select());
}

const placed = (owner: Owner, price = 30) => ({
  p_user_id: owner.member ?? NONE,
  p_guest_token: owner.guest ?? NONE,
  p_lines: lines(price),
  p_subtotal: price,
  p_coupon_id: NONE,
  p_request_id: crypto.randomUUID() as string,
});
const contact = { p_name: "Mei", p_phone: "+60123456789", p_remarks: "" };

/** A round at a table: RM 30 at A01, unless the test says otherwise. */
export const dineIn = (
  owner: Owner,
  requestId?: string,
  { table = "A01", price = 30, coupon = NONE } = {},
) =>
  db().rpc("place_order", {
    ...placed(owner, price),
    ...(requestId ? { p_request_id: requestId } : {}),
    p_coupon_id: coupon,
    p_table_no: table,
    p_mode: "dinein",
    p_pickup_when: "asap",
  });
export const pickup = (owner: Owner, branch: string, phone = contact.p_phone) =>
  db().rpc("place_pickup_order", {
    ...placed(owner),
    ...contact,
    p_phone: phone,
    p_branch_id: branch,
    p_when: "scheduled",
    p_collect_at: new Date(tomorrowNoon()).toISOString(),
  });
export const delivery = (owner: Owner, place: Place, phone = contact.p_phone) =>
  db().rpc("place_delivery_order", {
    ...placed(owner),
    ...contact,
    p_phone: phone,
    p_address: { label: "home", line: "2 Test Road", building: "", unit: "", city: "", state: "" },
    p_lat: place.lat,
    p_lng: place.lng,
    p_pref: "hand",
  });
