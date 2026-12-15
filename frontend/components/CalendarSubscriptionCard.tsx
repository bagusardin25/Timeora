"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Link2, RefreshCw, Rss } from "lucide-react";
import { toast } from "sonner";

import { useI18n } from "@/components/i18n-provider";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  createCalendarFeed,
  deleteCalendarFeed,
  getCalendarFeed,
  type CalendarFeed,
} from "@/lib/api";

/** "Subscribe in Google / Apple / Outlook" with a private, revocable link. */
export function CalendarSubscriptionCard() {
  const { t } = useI18n();
  const [feed, setFeed] = useState<CalendarFeed | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getCalendarFeed()
      .then((value) => { if (!cancelled) setFeed(value); })
      .catch(() => { if (!cancelled) setFeed({ url: null, webcal_url: null }); });
    return () => { cancelled = true; };
  }, []);

  const run = async (action: () => Promise<CalendarFeed | void>, done?: string) => {
    setBusy(true);
    try {
      const next = await action();
      setFeed(next ?? { url: null, webcal_url: null });
      setConfirmReset(false);
      if (done) toast.success(done);
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : t("feed.failed"));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!feed?.url) return;
    try {
      await navigator.clipboard.writeText(feed.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t("feed.copyFailed"));
    }
  };

  const url = feed?.url ?? null;
  const webcal = feed?.webcal_url ?? null;

  return (
    <Card className="mb-6 border-slate-200/80 shadow-sm dark:border-white/10">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Rss className="h-5 w-5 text-violet-600" />
          {t("feed.title")}
        </CardTitle>
        <p className="text-sm text-slate-500 dark:text-zinc-400">{t("feed.subtitle")}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {feed === null ? (
          <div className="h-10 animate-pulse rounded-xl bg-slate-100 dark:bg-zinc-800" aria-hidden />
        ) : !url ? (
          <Button onClick={() => void run(createCalendarFeed)} disabled={busy}>
            <Link2 className="mr-2 h-4 w-4" />
            {t("feed.create")}
          </Button>
        ) : (
          <>
            <div className="flex gap-2">
              <Input readOnly value={url} aria-label={t("feed.linkLabel")} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
              <Button type="button" variant="outline" onClick={() => void copy()} aria-label={t("feed.copy")}>
                {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                <span className="ml-2 hidden sm:inline">{copied ? t("feed.copied") : t("feed.copy")}</span>
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                className={buttonVariants({ variant: "outline", size: "sm" })}
                href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal ?? url)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("feed.addGoogle")}
              </a>
              <a
                className={buttonVariants({ variant: "outline", size: "sm" })}
                href={`https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(url)}&name=Timeora`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("feed.addOutlook")}
              </a>
              {webcal ? (
                <a className={buttonVariants({ variant: "outline", size: "sm" })} href={webcal}>
                  {t("feed.addApple")}
                </a>
              ) : null}
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">{t("feed.privacy")}</p>
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-white/5">
              {confirmReset ? (
                <>
                  <span className="text-xs text-amber-700 dark:text-amber-400">{t("feed.resetWarning")}</span>
                  <Button size="sm" variant="destructive" disabled={busy} onClick={() => void run(createCalendarFeed, t("feed.resetDone"))}>
                    {t("feed.resetConfirm")}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmReset(false)}>
                    {t("feed.cancel")}
                  </Button>
                </>
              ) : (
                <>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmReset(true)}>
                    <RefreshCw className="mr-2 h-3.5 w-3.5" />
                    {t("feed.reset")}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(deleteCalendarFeed, t("feed.offDone"))}>
                    {t("feed.turnOff")}
                  </Button>
                </>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
