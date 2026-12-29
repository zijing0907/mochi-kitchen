# Roadmap

- [x] Checkout sheet with dish options
- [x] Sign-in (email + password, Google, Lovable) and saved orders so cart and orders survive a refresh
- [x] Working points and coupons (each order earns points; coupons apply at checkout; Me page shows real numbers)
- [x] Guests order without registering (membership optional, for rewards and order history)
- [x] Table QR codes: scanning opens the menu for that table and the order carries the table number
- [x] Staff and admin logins with roles: staff see and update orders, admins manage staff and table QR codes
- [x] Order status shown to the customer
- [x] Live order updates for members, guests and the staff desk (20-second check as fallback)
- [x] Homepage with membership card, Order Now (delivery / pick-up) and Scan to Order; Express retired for new orders
- [x] Dine-in from a table QR: real tables (A01–A10), personal bill with rounds, pay at counter, one coupon per visit, points held until paid, table access that runs out, Leave table, no duplicate orders
- [x] Prices in Malaysian Ringgit (RM) everywhere; times in Malaysia time
- [x] Pickup: five fictional KL branches with search, nearest, favourites and directions; per-branch availability; ASAP or scheduled slots; name and mobile; demo payment with retry, cancel and refund; pickup number per branch and day; confirmation page with live tracking and QR
- [x] Delivery: address first (search, map pin, optional location, saved addresses), automatic nearest open branch, fees by distance with minimum spend and free delivery, demo payment, simulated live tracking with a demo control, ratings and Order Again
- [ ] Staff, admin and rider screens for delivery: move rider steps, mark a delivery failed and refund, change delivery fees and distance
- [ ] Scheduled delivery; real road routes and travel times; report a missing item; photo proof of delivery
- [ ] Staff screens for pickup: upcoming scheduled orders, scan the pickup QR, cancel/refund from the desk, mark uncollected orders
- [ ] Admin screens for branches: hours, preparation time, sold-out items, slot capacity
- [ ] Real payment gateway (Touch 'n Go, DuitNow QR, FPX, card) in place of the demo payment
- [ ] Staff screens for dine-in: mark a bill paid, close a table, one bill for the whole table (the payment step exists on the server, no screen yet)
- [ ] Admin screens for tables: add, rename, switch on/off, print each table's QR code, change how long table access lasts
- [ ] First admin: needs the email of the person who should manage staff
- [ ] Bring over existing members and orders from the old project, if there were any (needs an export)
- [ ] Wallet top-up (deferred; unfinished wallet entries hidden)
- [ ] README and publish

## Membership & Rewards

- [x] Hybrid rolling-spend tiers, validity, renewal and soft downgrade; points ledger and expiry; preserve balances
- [x] Membership card, Me/Profile, bear avatars, points history, Points Mall and My Coupons (EN/ZH)
- [x] Welcome/birthday/monthly perks, coupon-aware checkout, safe atomic redemption and profile editing
- [x] Test server rules, concurrent operations, privacy, customer screens and ordering regressions
- [x] Hosted Manage Account with account deletion enabled; separate confirmed app-personal-data erasure
- [ ] Automatic app-data cleanup after hosted account deletion (needs a verified deletion-event integration)
- [ ] Local Menu/Checkout fixes integration (needs the separate local source from the owner)

## Orders & Order History

- [x] Order records: cancellation reasons, 30-minute expiry for unpaid online orders, names and branch kept with each order, paged history with search
- [x] Orders page: Ongoing / Completed / Cancelled, type, date and search filters, month groups, Load more, one entry per personal dining visit
- [x] Order details, refund history, demo receipts (print / save as PDF), Order Again with menu checks, ratings for all three order types
- [x] Tests for guests and members; Dine-in, Pickup, Delivery and Membership re-checked
- [ ] Staff screens to mark a dining bill paid and to see cancellation reasons (deferred)
- [ ] Old orders placed before this change show today's menu names (no saved names to fall back on if a dish is later removed)

## Notification Centre

- [x] Phase 1: private notifications, announcements/read receipts, atomic events, reminders and live integration
- [x] Phase 2: shared unread badges, homepage/Me entry points and non-replaying live alerts
- [x] Phase 3: four-tab centre, grouped pagination, read actions, safe destinations and four demo promotions
- [x] Phase 4: automated/database tests, guest/member browser checks and ordering regressions

- Verification limit: actual hosted logout could not be confirmed in the sandbox; session removal and member/guest isolation passed.

## Customer Support & Help Centre

- [x] Help Centre articles, private enquiries with photos, conversation, reopening, follow-ups and general feedback (EN/ZH)
- [x] Get Help buttons on Order Details, Pickup, Delivery, My Bill and Receipts; unread count on the Help Centre row in Me
- [x] Automated, database and guest browser checks
- [ ] Signed-in member pages checked in a browser in this project (needs a member account to sign in with)
- [ ] Staff screens to answer enquiries (deferred; the server entry point exists)

## Move to this project

- [x] Code, database history (0000–0014) and private photo storage restored on a fresh database
- [x] Sign-in moved to this project's own accounts (the old project's accounts were not transferred)
- [ ] Original eight bear avatar drawings (not in the export; stand-ins in use until the image files are supplied)
- [ ] Self-service deletion of the sign-in account (was on the old hosted account page)

