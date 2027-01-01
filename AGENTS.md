<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- Orders are priced on the server: `saveOrder` (`src/lib/orders.server.ts`) prices the cart with `priceCart` from `src/lib/menu.ts` and writes through `public.place_order` (service role only). The browser never sends prices. Why: totals, coupons and points must not be forgeable.
- Members only read their own `profiles`, `coupons` and `orders` (RLS select-only); every write goes through the server. Why: points and coupons are money-like.
- Customer pages are public and guests order without an account: guest orders are written and read only by public server functions keyed by a private browser code (`guest_token`), never by RLS. Why: membership is optional.
- Sign-in is Lovable Cloud accounts (email + password, Google, Lovable) on `/auth`; `/reset-password` sets a new password. Auth state is read once, in `AuthProvider` (`src/lib/auth.tsx`), which calls `joinMember` (`joinNow` in `src/lib/member.server.ts`, `public.ensure_member`: profile, welcome gift, invited roles) before exposing the member; `"erased"` means the account was deleted, and the browser signs out; only `auth.tsx`, `staff-auth.ts`, `/auth` and `/reset-password` touch `supabase.auth`. Why: one sign-in path, and a member always has a profile before any page reads it.
- Staff/admin pages live under `src/routes/_authenticated/` (`ssr: false`), whose guard asks the server (`getDevice`, `staffAccess`) and sends everyone else to `/staff/lock` or `/staff/login`; every staff server function starts with `requireStaff` and passes its `actor` to a SQL function that checks their role at that branch (`public.staff_may`) in the same step. Why: the route guard protects only the page.
- Server-only helpers live in `src/lib/*.server.ts`; `*.functions.ts` files hold only server-function declarations. Why: keeps the admin client out of the browser bundle.
- Live order updates are data-free doorbells: a trigger on `orders` broadcasts `orders_changed` on private topics (`staff-orders` for admins, `staff-orders:<branch id>`, `staff-device:<tablet's code>`, `member-orders:<user id>`, `guest-orders:<sha256 of guest_token>`) and listeners refetch through their existing server functions. Never subscribe to `orders` row changes or put order data in a broadcast. Why: guest orders have no RLS identity, so row data must not travel over Realtime.
- Browser storage (language, cart) is read in `useEffect`, never during render. Why: SSR and first client render must match.
- Dine-in is decided by the device's table (`dining` in `src/lib/store.tsx`), never by a URL param or a mode picker: `/menu?table=` is checked by the server (`checkTable`), stored, then stripped from the address. Why: tables must be real and cannot be changed by accident.
- `table` is the code in a table's QR link (`cafe_tables.code`: unique, never changed) and finds it; `tableNo` (`table_no`) is only shown. Why: each branch can have an A01.
- `public.place_order` owns dine-in rules (active table, the customer's own `dining_sessions` row, one coupon per session, pending points, session access expiry); `public.confirm_dining_payment` is the only place pending points are released. Why: these rules must hold for every caller.
- Every order carries a browser-made `requestId`; `place_order` returns the first order for a repeated id. Why: double taps and retries must not duplicate orders.
- Order numbers (`261229-0001`) come only from `public.next_order_no`, one count per Malaysia date in `order_counters`, taken as the last step of placing an order. Never find an order by its number. Why: a shared number mixes up two customers' orders, and older numbers can repeat.
- A phone number typed at checkout belongs to that order; the profile takes it only when it has none. Why: ordering for someone else must not change a member's details.
- `dining_sessions` is a customer's personal bill, not a table bill; group them in a new table rather than widening it. Why: customers must never see each other's orders.
- Pick-up money rules live in the database: `place_pickup_order` only creates an order awaiting payment; `pay_pickup_order` is the only place a coupon is used and a pickup number given; `cancel_pickup_order` is the customer's only refund path, `complete_refund` the staff's; the `orders_status_rules` trigger makes statuses forward-only (but `kitchen_put_back` and a delivery that did not arrive) and is the only place pick-up pending points are released (on `done`). Why: retries, refunds and staff actions must never double-spend coupons or points.
- Online payments are simulated: the browser sends `succeed` to `payPickup`, and every attempt is logged in `order_payments` with `demo = true`. A real gateway swaps that argument for its webhook. Why: no gateway chosen yet.
- Prices and totals are whole Ringgit (`rm()`, `money()`); what staff take or give back is in sen (`_sen`, `rmSen()`); see `src/lib/pickup.ts`. Why: cash has sen.
- Malaysia time (UTC+8) for opening hours, slots and pickup dates is computed with the pure helpers in `src/lib/pickup.ts` and re-checked in SQL; never the device's time zone. Why: devices and servers may be elsewhere.
- Branches and their menu exceptions are public tables read with the publishable key (`src/lib/branches.server.ts`); the chosen branch, favourites and a guest's contact stay in the browser (`StoreProvider`); a member's details are never kept there after they leave. Why: guests have no account, and phones are shared.
- Show an order's type, table or branch, status and collection time through the hooks in `src/lib/order-label.ts`. Why: one label everywhere.
- Visible strings belong to both dictionaries in `src/lib/i18n.tsx`; `{one|other}` in a text picks the word for the count given to `tn`. Only `src/lib/error-page.ts` repeats its few words, because it must work without the app. Why: EN/ZH support.
- The kitchen, the counter, handing orders over, delivery, membership, order history, customer support, loading, staff sign-in, roles, shared tablets and PINs, guest limits, linking a guest's table bill, choosing pick-up or delivery, order types, live updates and notifications: `src/lib/AGENTS.md`. Read it before changing these, also in the database.
