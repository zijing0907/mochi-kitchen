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
