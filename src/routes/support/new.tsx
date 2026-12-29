import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ChevronLeft, Minus, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { BottomSheet } from "@/components/BottomSheet";
import { LoadNote } from "@/components/LoadNote";
import { useLineText } from "@/components/OrderParts";
import { PageHeader } from "@/components/PageHeader";
import { PhotoPicker, usePhotos } from "@/components/SupportPhotos";
import { useI18n } from "@/lib/i18n";
import { useLoad } from "@/lib/load";
import { DETAIL_KEY, useStore } from "@/lib/store";
import {
  CATEGORY_KEYS,
  ITEMS_REQUIRED,
  ITEM_CATEGORIES,
  MAX_MESSAGE,
  MIN_DESCRIPTION,
  RESOLUTIONS,
  SUPPORT_KEY,
  fill,
  suggestedCategories,
  type Category,
  type ItemPick,
  type Resolution,
} from "@/lib/support";
import { tooMany } from "@/lib/too-many";
import { clearSupportRequest, supportRequestId, useSupport } from "@/lib/use-support";

export const Route = createFileRoute("/support/new")({
  validateSearch: (s: Record<string, unknown>): { order?: string; follow?: string } => ({
    ...(typeof s["order"] === "string" ? { order: s["order"] } : {}),
    ...(typeof s["follow"] === "string" ? { follow: s["follow"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Submit an enquiry — Mochi's Little Kitchen" },
      { name: "description", content: "Send a private enquiry to Mochi's Little Kitchen about an order or your account." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Submit an enquiry — Mochi's Little Kitchen" },
      { property: "og:description", content: "Send a private enquiry to Mochi's Little Kitchen about an order or your account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NewEnquiryPage,
});

const UUID = /^[0-9a-f-]{36}$/i;
const resolutionKeys = { explain: "supResExplain", replace: "supResReplace", refund_review: "supResRefund" } as const;

function NewEnquiryPage() {
  const { t, tn } = useI18n();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const lineText = useLineText();
  const support = useSupport();
  const { historyOwner, loadOrderDetail } = useStore();
  const photos = usePhotos();
  const follow = search.follow && UUID.test(search.follow) ? search.follow : null;

  const parent = useQuery({
    queryKey: [SUPPORT_KEY, support.owner, "parent", follow],
    queryFn: () => support.detail(follow ?? "", null, 1),
    enabled: follow !== null && support.owner !== null,
  });
  const orderId = search.order && UUID.test(search.order) ? search.order : (parent.data?.order?.id ?? null);
  const detail = useQuery({
    queryKey: [...DETAIL_KEY, historyOwner, orderId],
    queryFn: () => loadOrderDetail(orderId ?? ""),
    enabled: orderId !== null && historyOwner !== null,
  });
  const orders = detail.data?.group.orders ?? [];
  const order = orders.find((o) => o.id === orderId) ?? orders[0] ?? null;

  // What this enquiry is about, while that is not known. Until it is, nothing can be sent: the enquiry
  // would reach the team without its order. Leaving the order out is only ever the customer's choice.
  const parentLoad = useLoad(parent);
  const orderLoad = useLoad(detail);
  const unknown =
    follow !== null && !parent.data
      ? ({
          load: parentLoad,
          loading: "supParentLoading",
          failed: "supParentFailed",
          missing: "supNotFound",
        } as const)
      : orderId !== null && !order
        ? ({
            load: orderLoad,
            loading: "supOrderLoading",
            failed: "supOrderFailed",
            missing: "supOrderMissing",
          } as const)
        : null;
  const waiting = unknown?.load.state === "loading" || unknown?.load.state === "offline";
  const categories = suggestedCategories(
    order ? { mode: order.mode, status: order.status, payment: order.payment } : null,
    support.member,
  );

  const [chosen, setCategory] = useState<Category | null>(null);
  const category = chosen && categories.includes(chosen) ? chosen : null;
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [body, setBody] = useState("");
  const [resolution, setResolution] = useState<Resolution | null>(null);
  const [existing, setExisting] = useState<{ id: string; reference: string } | null>(null);
  const withItems = category !== null && ITEM_CATEGORIES.includes(category) && orders.length > 0;
  const items: ItemPick[] = withItems
    ? Object.entries(picks).flatMap(([key, qty]) => {
        const [id, line] = key.split(":");
        return qty > 0 && id ? [{ orderId: id, line: Number(line), qty }] : [];
      })
    : [];

  const done = async (ticketId: string, reference: string) => {
    clearSupportRequest();
    photos.reset();
    void support.refresh();
    toast.success(fill(t("supSaved"), { reference }));
    await navigate({ to: "/support/$ticketId", params: { ticketId }, replace: true });
  };
  const send = useMutation({
    mutationFn: async (force: boolean) => {
      if (!category) throw new Error("no category");
      const text = body.trim();
      const input = {
        category,
        subject: (text.split("\n")[0] ?? text).slice(0, 80),
        body: text,
        orderId: order?.id ?? null,
        items,
        resolution: order ? resolution : null,
        attachments: photos.ids,
        parent: follow,
        force,
      };
      return support.submit({ ...input, requestId: supportRequestId(JSON.stringify([support.owner, input])) });
    },
    onSuccess: async (r) => {
      if (r.ok) await done(r.id, r.reference);
      else if (r.error === "existing") setExisting({ id: r.id, reference: r.reference });
      else if (r.error === "too_many_requests") toast.error(tooMany(tn, r.minutes));
      else
        toast.error(
          t(r.error === "invalid" ? "supInvalid" : r.error === "not_found" ? "supOrderMissing" : r.error === "parent_open" ? "supParentOpen" : "supFailed"),
        );
    },
    onError: () => toast.error(t("supFailed")),
  });
  /**
   * What is added to an open enquiry. That can only be words and photos, so the items and the wish
   * the customer picked are written under the words.
   */
  const messageText = () => {
    const chosen = orders.flatMap((o) => {
      const lines = items.flatMap((pick) => {
        const line = pick.orderId === o.id ? o.lines[pick.line] : undefined;
        if (!line) return [];
        const { name, options } = lineText(line);
        return [`• ${pick.qty} × ${name}${options ? ` (${options})` : ""}`];
      });
      return lines.length > 0 && orders.length > 1
        ? [fill(t("supOrderNo"), { number: o.orderNo }), ...lines]
        : lines;
    });
    return [
      body.trim(),
      ...(chosen.length > 0 ? [`${t("supAffected")}:\n${chosen.join("\n")}`] : []),
      ...(order && resolution ? [`${t("supPreferred")}: ${t(resolutionKeys[resolution])}`] : []),
    ].join("\n\n");
  };
  const addTo = useMutation({
    mutationFn: async ({ text, ...ticket }: { id: string; reference: string; text: string }) => {
      const r = await support.message({
        ticketId: ticket.id,
        requestId: supportRequestId(JSON.stringify([support.owner, ticket.id, text, photos.ids])),
        body: text,
        attachments: photos.ids,
        reopen: false,
      });
      if (!r.ok) throw new Error(r.error);
      return ticket;
    },
    onSuccess: (ticket) => done(ticket.id, ticket.reference),
    onError: () => toast.error(t("supFailed")),
  });
  const busy = send.isPending || addTo.isPending;
  const submit = () => {
    if (busy) return;
    if (unknown)
      toast.error(
        t(
          waiting
            ? "supStillLoading"
            : unknown.load.state === "failed"
              ? unknown.failed
              : unknown.missing,
        ),
      );
    else if (!category) toast.error(t("supIssue"));
    else if (ITEMS_REQUIRED.includes(category) && items.length === 0) toast.error(t("supItemsNeeded"));
    else if (body.trim().length < MIN_DESCRIPTION) toast.error(t("supTooShort"));
    else if (photos.pending) toast.error(t("supPhotoWait"));
    else send.mutate(false);
  };

  const box = "rounded-xl bg-card p-4 shadow-xs";
  return (
    <div className="min-h-full bg-dots pb-6">
      <PageHeader title={t("supNew")} />
      <Link to="/help" className="mx-4 mt-2 flex items-center gap-1 text-xs text-primary">
        <ChevronLeft className="h-4 w-4" />
        {t("supBackHelp")}
      </Link>
      <form
        className="space-y-3 px-4 pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <section className={`${box} text-sm`} data-testid="enquiry-context">
          {parent.data && <p className="mb-1 text-xs text-muted-foreground">{fill(t("supFollowOf"), { reference: parent.data.ticket.reference })}</p>}
          {unknown ? (
            <>
              <LoadNote
                load={unknown.load}
                loading={t(unknown.loading)}
                failed={t(unknown.failed)}
                className="py-2"
              />
              {unknown.load.state === "ready" && <p role="alert">{t(unknown.missing)}</p>}
              {!waiting && (
                <Link
                  to="/support/new"
                  search={{}}
                  replace
                  className="mt-3 block text-center text-xs text-primary underline"
                >
                  {t("supGeneralInstead")}
                </Link>
              )}
            </>
          ) : order ? (
            <p className="font-bold">{fill(t("supOrderNo"), { number: order.pickupNo ?? order.orderNo })}</p>
          ) : (
            <p>{t("supNoOrder")}</p>
          )}
        </section>

        {/* Which issues fit depends on the order, so they wait for it. */}
        {!unknown && (
          <fieldset className={box}>
            <legend className="float-left mb-3 w-full text-sm font-bold">{t("supIssue")}</legend>
            {/* The title floats, so the choices start on a new line instead of being squeezed beside it. */}
            <div className="clear-both flex flex-wrap gap-2">
              {categories.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={category === c}
                  onClick={() => setCategory(c)}
                  className={`rounded-full px-3 py-1.5 text-xs ${category === c ? "bg-primary font-bold text-primary-foreground" : "bg-secondary text-ink"}`}
                >
                  {t(CATEGORY_KEYS[c])}
                </button>
              ))}
            </div>
          </fieldset>
        )}

        {withItems && category && (
          <section className={box}>
            <h2 className="mb-2 text-sm font-bold">{t(ITEMS_REQUIRED.includes(category) ? "supItems" : "supItemsOptional")}</h2>
            {orders.map((o) => (
              <div key={o.id} className="mb-2">
                {orders.length > 1 && <p className="mb-1 text-[11px] font-bold text-muted-foreground">{fill(t("supOrderNo"), { number: o.orderNo })}</p>}
                <ul className="space-y-2">
                  {o.lines.map((line, i) => {
                    const key = `${o.id}:${i}`;
                    const qty = picks[key] ?? 0;
                    const text = lineText(line);
                    const set = (n: number) => setPicks((all) => ({ ...all, [key]: Math.max(0, Math.min(line.qty, n)) }));
                    return (
                      <li key={key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-xs">
                        <span className="min-w-0">
                          <span className="block truncate font-bold">{text.name}</span>
                          <span className="block truncate text-muted-foreground">
                            {text.options ? `${text.options} · ` : ""}
                            {t("supQtyOf").replace("{n}", String(line.qty))}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          <button type="button" aria-label={`${t("supLess")}: ${text.name}`} disabled={qty === 0} onClick={() => set(qty - 1)} className="flex h-7 w-7 items-center justify-center rounded-full bg-secondary disabled:opacity-40">
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-4 text-center font-bold" data-testid="item-qty">{qty}</span>
                          <button type="button" aria-label={`${t("supMoreQty")}: ${text.name}`} disabled={qty >= line.qty} onClick={() => set(qty + 1)} className="flex h-7 w-7 items-center justify-center rounded-full bg-secondary disabled:opacity-40">
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </section>
        )}

        <section className={box}>
          <label htmlFor="enquiry-body" className="text-sm font-bold">{t("supDescribe")}</label>
          <textarea
            id="enquiry-body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={MAX_MESSAGE}
            rows={5}
            className="mt-2 w-full rounded-xl border border-border bg-background p-3 text-sm outline-hidden focus:border-primary"
          />
          <p className="mt-1 text-[11px] text-muted-foreground">{t("supDescribeHint")}</p>
        </section>

        <section className={box}>
          <h2 className="text-sm font-bold">{t("supPhotos")}</h2>
          <p className="mt-1 mb-3 text-[11px] text-muted-foreground">{t("supPhotosHint")}</p>
          <PhotoPicker ctl={photos} disabled={busy || support.owner === null} />
        </section>

        {order && (
          <fieldset className={box}>
            <legend className="float-left mb-3 w-full text-sm font-bold">{t("supResolution")}</legend>
            <div className="clear-both flex flex-wrap gap-2">
              {RESOLUTIONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={resolution === r}
                  onClick={() => setResolution(resolution === r ? null : r)}
                  className={`rounded-full px-3 py-1.5 text-xs ${resolution === r ? "bg-primary font-bold text-primary-foreground" : "bg-secondary text-ink"}`}
                >
                  {t(resolutionKeys[r])}
                </button>
              ))}
            </div>
          </fieldset>
        )}

        <p className="text-[11px] leading-5 text-muted-foreground">{t("supNoPromise")}</p>
        {!support.member && <p className="text-[11px] leading-5 text-muted-foreground">{t("supGuestNote")}</p>}
        <button
          type="submit"
          disabled={busy || support.owner === null}
          className="w-full rounded-full bg-primary py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-50"
        >
          {t(busy ? "supSending" : "supSubmit")}
        </button>
      </form>

      <BottomSheet open={existing !== null} onClose={() => setExisting(null)} title={t("supExistingTitle")}>
        {existing && (
          <div className="px-4 pb-6 text-sm leading-6">
            <p>{fill(t("supExistingBody"), { reference: existing.reference })}</p>
            <div className="mt-4 grid gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const text = messageText();
                  setExisting(null);
                  if (text.length > MAX_MESSAGE) toast.error(t("supTooLong"));
                  else addTo.mutate({ ...existing, text });
                }}
                className="rounded-full bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground"
              >
                {fill(t("supAddExisting"), { reference: existing.reference })}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setExisting(null);
                  send.mutate(true);
                }}
                className="rounded-full border border-border px-4 py-2.5 text-sm"
              >
                {t("supSendSeparate")}
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
