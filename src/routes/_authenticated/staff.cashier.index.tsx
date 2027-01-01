import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { LoadNote, StaleNote } from "@/components/LoadNote";
import { CartBar, CartDrawer } from "@/components/staff/counter/CartDrawer";
import { CouponDialog, LostCouponDialog } from "@/components/staff/counter/CouponDialog";
import { DishDialog } from "@/components/staff/counter/DishDialog";
import { MemberDialog } from "@/components/staff/counter/MemberDialog";
import { MenuSide } from "@/components/staff/counter/MenuSide";
import { OpenPayments } from "@/components/staff/counter/OpenPayments";
import { OrderPanel, type Wish } from "@/components/staff/counter/OrderPanel";
import { HoldDialog, NoteDialog } from "@/components/staff/counter/SmallDialogs";
import { TableDialog } from "@/components/staff/counter/TableDialog";
import { useOrderActions } from "@/components/staff/counter/use-order-actions";
import { Ask } from "@/components/staff/dialogs";
import { card } from "@/components/staff/styles";
import { addToCart, cartCount, parseLineKey } from "@/lib/cart";
import { changeLine, dishOf } from "@/lib/counter";
import { useI18n } from "@/lib/i18n";
import type { Dish } from "@/lib/menu";
import { useBefore, useTill } from "@/lib/till";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/staff/cashier/")({ component: CashierPage });

/** What is open on top of the page. */
type Open =
  | { what: "table" | "member" | "coupon" | "note" | "hold" }
  /** With `key`, a line that is in the order already. */
  | { what: "dish"; dish: Dish; key?: string }
  /** An earlier version of this order reached the kitchen. */
  | { what: "before"; orderNo: string; billId: string };

function CashierPage() {
  const { t, tn, fill } = useI18n();
  const navigate = useNavigate();
  const till = useTill();
  const { order, trouble, waiting, load, info, change, isLocked, setMember, start } = till;
  const { busy, sendRound, holdOrder } = useOrderActions();
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);

  // On a tablet that is turned around, the drawer gives way to the panel next to the menu.
  const [drawer, setDrawer] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!drawer) return;
    const look = () => {
      if (panel.current?.getClientRects().length) setDrawer(false);
    };
    window.addEventListener("resize", look);
    return () => window.removeEventListener("resize", look);
  }, [drawer]);

  // The coupon stopped counting. Whoever says they will order more is not asked again until it has counted.
  const before = useBefore(till);
  const [waits, setWaits] = useState<string | null>(null);
  const troubled = trouble !== null && !waiting && cartCount(order.lines) > 0;
  useEffect(() => {
    if (!troubled) setWaits(null);
  }, [troubled]);
  const lost = troubled && waits !== order.couponId;

  const pay = (billId?: string) =>
    void navigate({ to: "/staff/cashier/pay", search: billId ? { bills: [billId] } : {} });
  const send = async (thenPay: boolean) => {
    const sent = await sendRound();
    if (sent.next === "table") setOpen({ what: "table" });
    if (sent.next === "before") setOpen({ what: "before", ...sent });
    if (sent.next !== "sent") return;
    setDrawer(false);
    if (thenPay) pay(sent.billId);
    else toast.success(tn("sentOrder", sent.orderNo));
  };
  const onWish = (wish: Wish) => {
    if (isLocked()) return;
    if (wish === "send" || wish === "charge") {
      if (troubled) return setWaits(null);
      if (order.mode === "takeaway") return pay();
      if (!order.table && !order.bill) return setOpen({ what: "table" });
      return void send(wish === "charge");
    }
    // Whose name is known needs no asking.
    if (wish === "hold" && order.memberId) return void holdOrder("").then(() => setDrawer(false));
    // A coupon belongs to somebody.
    setOpen({ what: wish === "coupon" && !order.memberId ? "member" : wish });
    setForCoupon(wish === "coupon" && !order.memberId);
  };
  const [forCoupon, setForCoupon] = useState(false);

  const pickDish = (dish: Dish) => {
    if (isLocked()) return;
    if (dish.options) setOpen({ what: "dish", dish });
    else if ((order.lines[dish.id] ?? 0) === 0)
      change({ lines: changeLine(order.lines, dish.id, 1) });
    else change({ lines: addToCart(order.lines, dish.id) });
  };
  const editLine = (key: string) => {
    const { dish } = dishOf(key);
    if (dish && !isLocked()) setOpen({ what: "dish", dish, key });
  };
  const orderPanel = (
    <OrderPanel busy={busy} onWish={onWish} onChange={editLine} className="flex-1" />
  );
  return (
    <div className="h-full overflow-y-auto [container:till/size]">
      <div className="grid min-h-full grid-rows-[minmax(0,1fr)_auto] px-3 till:h-full till:grid-rows-[minmax(0,1fr)] till:grid-cols-[minmax(0,1fr)_clamp(20.5rem,41.5cqw,27.5rem)] till:gap-3.5 md:px-4.5">
        <MenuSide
          onPick={pickDish}
          notes={
            info ? (
              <>
                <StaleNote load={load} className="mb-3 text-sm" />
                <OpenPayments />
              </>
            ) : (
              <LoadNote load={load} failed={t("counterLoadFailed")} className="mb-3 px-4 py-2" />
            )
          }
        />
        <div
          ref={panel}
          className={cn(card, "my-3 hidden min-h-0 flex-col px-4.5 pt-3 pb-4 till:flex")}
        >
          {orderPanel}
        </div>
        <CartBar onOpen={() => setDrawer(true)} />
      </div>
      <CartDrawer open={drawer} onClose={() => setDrawer(false)}>
        {orderPanel}
      </CartDrawer>

      {open?.what === "dish" && (
        <DishDialog
          dish={open.dish}
          had={
            open.key === undefined
              ? undefined
              : { choices: parseLineKey(open.key).choices, qty: order.lines[open.key] ?? 1 }
          }
          onDone={(key, qty) => {
            const had = open.key;
            const count = had === undefined ? (order.lines[key] ?? 0) + qty : qty;
            change({ lines: changeLine(order.lines, had ?? key, count, key) });
            close();
          }}
          onClose={close}
        />
      )}
      {open?.what === "table" && <TableDialog onClose={close} />}
      {open?.what === "member" && (
        <MemberDialog
          onAdd={(member) => {
            setMember(member);
            setOpen(forCoupon ? { what: "coupon" } : null);
          }}
          onClose={close}
        />
      )}
      {open?.what === "coupon" && <CouponDialog onClose={close} />}
      {open?.what === "note" && (
        <NoteDialog
          note={order.note}
          onSave={(note) => {
            change({ note });
            close();
          }}
          onClose={close}
        />
      )}
      {open?.what === "hold" && (
        <HoldDialog
          name={order.name}
          busy={busy}
          onHold={(name) => {
            void holdOrder(name).then((held) => {
              if (!held) return;
              close();
              setDrawer(false);
            });
          }}
          onClose={close}
        />
      )}
      {open?.what === "before" && (
        <Ask
          title={t("sentBefore")}
          stay={t("startNewOrder")}
          onStay={() => {
            start();
            close();
          }}
          actions={[
            {
              label: t("lookAtBill"),
              run: () => {
                start();
                pay(open.billId);
              },
            },
          ]}
        >
          <p>{fill("sentBeforeNote", { n: open.orderNo })}</p>
        </Ask>
      )}
      {lost && open === null && (
        <LostCouponDialog
          trouble={trouble}
          before={before()}
          onAddMore={() => setWaits(order.couponId)}
        />
      )}
    </div>
  );
}
