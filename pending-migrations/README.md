# Database changes that are not live yet

These files are not applied to the live database. Lovable applies them, in the order of their
numbers and exactly as they are. Tests use a throwaway database on this computer only.

## 0021_staff_branches_roles_audit.sql

Staff work at branches, as a cashier, in the kitchen or as branch manager. Admins stay as they are.

- New tables: `staff_members`, `staff_assignments` and `staff_audit` (who changed what, and when).
- `role_invites` also holds a name and a branch.
- Tables A01 to A10 are at KLCC, the demo's main branch. Their QR codes stay as they are.
- What a branch does not sell (`branch_menu_overrides`) can no longer be ordered at its tables either: one
  trigger checks every kind of order.
- `orders.started_at` says when staff started on an order, so the staff bell can show new rounds at tables.
  Orders from before count as started.
- No order, dining session, customer, point or coupon is changed.
- Five old functions go, because the new ones replace them: `invite_staff(uuid, text, app_role)`,
  `cancel_role_invite`, `remove_staff_role`, `list_role_invites` and `list_staff`.

**Apply it first, and publish the app right after.** The new app needs it. In between, the customer pages
of an older app keep working, but its staff pages use those five functions.

### Afterwards

1. **First admin.** They sign in with this address and confirm it within 7 days:

   ```sql
   INSERT INTO public.role_invites (email, role, name) VALUES ('<their email>', 'admin', '<their name>');
   ```

2. **Staff from before this change** can still sign in, but see nothing until an admin gives them a
   branch on `/staff/team`.
3. **Tables at other branches.** `code` is what the QR link carries (`/menu?table=TTDI-A01`), and no two
   tables share one. `table_no` is what people see, so each branch can have an A01:

   ```sql
   INSERT INTO public.cafe_tables (code, table_no, branch_id)
     SELECT 'TTDI-A01', 'A01', id FROM public.branches WHERE code = 'ttdi';
   ```

   To move a table that was used, switch it off (`active = false`) and add a new one: its orders belong
   to its branch.

## 0022_shared_devices_and_pins.sql

The café's own tablets: a manager or admin approves one for a branch, and from then on the team signs in on it
with their own PINs.

- New tables: `staff_devices`, `staff_device_sessions`, `staff_pins`, `staff_pin_salt` and `staff_pin_tickets`.
  Only the app's server can read them, and what is kept of a PIN not even that.
- `staff_audit` also holds what happens at a tablet.
- `cafe_settings` has two new numbers: `device_lock_minutes` (5) is after how long a tablet locks by itself, and
  `device_unused_days` (30) after how long without use it has to be approved again.
- `staff_move_order` can also be asked for somebody at a tablet. An app from before this change can still use it.
- No order, customer, member of staff or table is changed.

**Apply it right after 0021, and publish the app after both.** The new app needs it on every staff page.

### Afterwards

1. **First tablet.** Open the published site in the tablet's own browser, sign in on `/staff/login` as a manager or
   admin, then tap Devices, Setup guide and Authorise. In the preview inside the Lovable editor this does not stick,
   because browsers keep no such cookie for a page inside another one.
2. **PINs.** Everybody chooses their own on the locked tablet, with "First time? Set up PIN". They need a password for
   that; whoever has only ever used Google gets one with "Forgot password?" on the sign-in page.
3. **The server's secret key.** PINs are scrambled with it. If it is ever replaced, everybody sets up their PIN again;
   the tablets stay approved.

## 0023_cashier_payments_refunds.sql

The counter: takeaway orders, taking payments, orders on hold, receipts, and refunds that a manager approves.

- New tables: `counter_payments`, `counter_payment_bills`, `held_orders`, `order_refunds` and `receipt_copies`.
  Only the app's server can read them, and only the functions here can change them.
- `orders` can be `takeaway` and be paid in `cash`, and has `taken_by` (who took it) and `refunded_sen`.
- `dining_sessions.paying_id` locks a bill while it is being paid. `coupons.held_for` keeps a coupon for it.
- `place_order`, `confirm_dining_payment` and `link_guest_bill` wait for such a payment. `enter_pin` works as before.
- Money that was given back in part no longer counts towards a member's level. Until now there was none.
- Card, DuitNow QR, the printer and the receipt emails are pretend ones. Nothing is charged and nothing is sent.
- No order, bill, customer, point or coupon is changed.

**Apply it right after 0022, and publish the app after all three.** The new app needs it on every page that shows
orders. An app from before this change keeps working.

### Afterwards

Refunds need a branch manager or an admin with a PIN (see 0022). Nobody can approve a refund they asked for
themselves, so a branch where only one person works asks an admin.

## 0024_kitchen_display.sql

The kitchen display: tickets by station, Ready with five seconds to undo it, and what was cancelled.

- New tables: `dish_stations`, `kitchen_stations`, `kitchen_marks` and `kitchen_notices`. Only the app's server can
  read them, and only the functions here can change them.
- Each branch has its own `warn_minutes` (8) and `late_minutes` (15). Managers and admins change them on the Overview.
- An order has to be started on before it can be ready, and is ready once every station has finished.
- What is ready can be put back, until it is collected, served or with a rider.
- Customers also hear when a takeaway or a delivery is ready.
- A demo delivery waits for the kitchen now, instead of being made by itself. Its rider still comes by itself.
- `staff_device_sessions.kitchen` keeps a shared tablet on the display until somebody enters a PIN there.
- No order, bill, customer, point or coupon is changed.

**Apply it right after 0023, and publish the app right after all four.** The new app needs it on every staff page. On
the staff pages of an older one, an order that was marked ready can stay "preparing" for a while.

### Afterwards

A new dish needs a row that says where it is made. Without one it is made at Hot food:

```sql
INSERT INTO public.dish_stations (dish_id, station) VALUES ('<dish id>', 'drinks'); -- or 'bakery', 'hot'
```

## 0025_pickup_delivery_handover.sql

Handing over what was ordered online: who collects a pickup, which rider takes a delivery, and what becomes of one that
did not reach its customer.

- New tables: `riders`, `rider_assignments`, `delivery_failures`, `handover_steps`, `order_events` and
  `manager_approvals`. Only the app's server can read them, and only the functions here can change them.
- What staff hand over can be undone for five seconds, and so can sending the rider once more or keeping a delivery at
  the branch. Until then it is only noted: no customer is told, and no points are given.
- `cafe_settings` has three new numbers. `handover_warn_minutes` (15) and `handover_late_minutes` (30) are after how long
  something that is ready and was not fetched turns yellow and red. `hold_minutes` (60) is how long a delivery that came
  back is kept.
- A pickup can be collected only once all of it is ready.
- A demo delivery's rider still comes by itself, but waits at the branch now until staff hand the order over. What is
  under way keeps its rider.
- An order that the kitchen makes again stays the same order: paid, counted and rewarded once.
- A manager can approve the refund of an undelivered order with their own PIN. The delivery fee stays.
- No order, bill, customer, point or coupon is changed.

**Apply it right after 0024, and publish the app right after all five.** The new app needs it on every staff page, and on
every page that shows customers a delivery. An older one has no button for handing an order to a rider, so its demo
deliveries stay at the branch.

### Afterwards

1. **Managers' PINs.** Deciding about an undelivered order at a cashier's tablet, and every refund of one, needs a branch
   manager or an admin with a PIN (see 0022).
2. **How long things may take** is the same at every branch:

   ```sql
   UPDATE public.cafe_settings SET handover_warn_minutes = 10, handover_late_minutes = 20, hold_minutes = 90;
   ```

3. **The riders are made up.** To add one, or to stop sending one:

   ```sql
   INSERT INTO public.riders (name, plate) VALUES ('<name>', '<plate>');
   UPDATE public.riders SET active = false WHERE plate = 'VDM 4821';
   ```
