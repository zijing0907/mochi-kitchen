import { useMutation } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft, Heart } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/PageHeader";
import { useI18n } from "@/lib/i18n";
import { FEEDBACK_TOPICS, MIN_DESCRIPTION, type FeedbackTopic } from "@/lib/support";
import { tooMany } from "@/lib/too-many";
import { clearSupportRequest, supportRequestId, useSupport } from "@/lib/use-support";

export const Route = createFileRoute("/feedback")({
  head: () => ({
    meta: [
      { title: "Share feedback — Mochi's Little Kitchen" },
      { name: "description", content: "Tell Mochi's Little Kitchen what you love or what could be better." },
      { property: "og:title", content: "Share feedback — Mochi's Little Kitchen" },
      { property: "og:description", content: "Tell Mochi's Little Kitchen what you love or what could be better." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: FeedbackPage,
});

const topicKeys = { food: "fbTopicFood", service: "fbTopicService", app: "fbTopicApp", idea: "fbTopicIdea", other: "fbTopicOther" } as const;

/** General feedback: saved and acknowledged. It opens no conversation and has no status to follow. */
function FeedbackPage() {
  const { t, tn } = useI18n();
  const { owner, feedback } = useSupport();
  const [topic, setTopic] = useState<FeedbackTopic>("food");
  const [body, setBody] = useState("");
  const [done, setDone] = useState(false);
  const send = useMutation({
    mutationFn: async () => {
      const text = body.trim();
      const saved = await feedback({ requestId: supportRequestId(JSON.stringify(["feedback", owner, topic, text])), topic, body: text });
      if (!saved) throw new Error("not saved");
      return saved;
    },
    onSuccess: (saved) => {
      if (saved !== true) {
        toast.error(tooMany(tn, saved.minutes));
        return;
      }
      clearSupportRequest();
      setBody("");
      setDone(true);
    },
    onError: () => toast.error(t("supFailed")),
  });

  return (
    <div className="min-h-full bg-dots pb-6">
      <PageHeader title={t("fbShare")} />
      <Link to="/help" className="mx-4 mt-2 flex items-center gap-1 text-xs text-primary">
        <ChevronLeft className="h-4 w-4" />
        {t("supBackHelp")}
      </Link>
      {done ? (
        <section className="mx-4 mt-4 rounded-xl bg-card p-6 text-center shadow-xs" role="status" data-testid="feedback-thanks">
          <Heart className="mx-auto mb-3 h-8 w-8 text-primary" />
          <p className="text-sm font-bold">{t("fbThanks")}</p>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">{t("fbThanksBody")}</p>
          <div className="mt-4 flex flex-col items-center gap-3">
            <Link to="/support/new" className="rounded-full bg-primary px-6 py-2 text-sm font-bold text-primary-foreground">
              {t("supNew")}
            </Link>
            <button type="button" onClick={() => setDone(false)} className="text-xs text-primary underline">
              {t("fbAnother")}
            </button>
          </div>
        </section>
      ) : (
        <form
          className="mx-4 mt-4 space-y-4 rounded-xl bg-card p-4 shadow-xs"
          onSubmit={(e) => {
            e.preventDefault();
            if (body.trim().length < MIN_DESCRIPTION) toast.error(t("supTooShort"));
            else if (!send.isPending) send.mutate();
          }}
        >
          <p className="text-xs leading-5 text-muted-foreground">{t("fbIntro")}</p>
          <fieldset>
            <legend className="mb-2 text-xs font-bold">{t("fbTopic")}</legend>
            <div className="flex flex-wrap gap-2">
              {FEEDBACK_TOPICS.map((x) => (
                <button
                  key={x}
                  type="button"
                  aria-pressed={topic === x}
                  onClick={() => setTopic(x)}
                  className={`rounded-full px-3 py-1.5 text-xs ${topic === x ? "bg-primary font-bold text-primary-foreground" : "bg-secondary text-ink"}`}
                >
                  {t(topicKeys[x])}
                </button>
              ))}
            </div>
          </fieldset>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={1000}
            rows={5}
            aria-label={t("fbPlaceholder")}
            placeholder={t("fbPlaceholder")}
            className="w-full rounded-xl border border-border bg-background p-3 text-sm outline-hidden focus:border-primary"
          />
          <button
            type="submit"
            disabled={owner === null || send.isPending}
            className="w-full rounded-full bg-primary py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-50"
          >
            {t(send.isPending ? "supSending" : "fbSend")}
          </button>
          <p className="text-center text-xs text-muted-foreground">
            {t("fbNeedHelp")}{" "}
            <Link to="/support/new" className="font-bold text-primary underline">
              {t("supNew")}
            </Link>
          </p>
        </form>
      )}
    </div>
  );
}
