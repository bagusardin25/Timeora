"use client";

import { useEffect, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";

import { useI18n } from "@/components/i18n-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchRemotePreferences, saveRemotePreferences } from "@/lib/api";
import type { Locale } from "@/lib/i18n/types";
import {
  mergeRemotePreferences,
  readStoredPreferences,
  savePreferences,
  toRemotePreferences,
  type UserPreferences,
} from "@/lib/preferences";

export const ONBOARDED_KEY = "timeora_onboarded";

const FALLBACK_ZONES = ["UTC", "Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura", "Asia/Singapore", "Europe/London", "America/New_York"];

function timeZones(current: string): string[] {
  let zones: string[] = FALLBACK_ZONES;
  try {
    const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone");
    if (supported?.length) zones = supported;
  } catch {
    /* older browsers: keep the short list */
  }
  return current && !zones.includes(current) ? [current, ...zones] : zones;
}

function markOnboarded() {
  try {
    window.localStorage.setItem(ONBOARDED_KEY, "1");
  } catch {
    /* private mode: the dialog may show again, which is harmless */
  }
}

/**
 * First-run setup: language, timezone and working hours. Shown once per
 * account; skipped when the account already has saved preferences (a
 * returning user on a new device gets them applied instead).
 */
export function OnboardingDialog({ onComplete }: { onComplete?: (prefs: UserPreferences) => void }) {
  const { t, locale, setLocale } = useI18n();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [prefs, setPrefs] = useState<UserPreferences | null>(null);

  useEffect(() => {
    if (window.localStorage.getItem(ONBOARDED_KEY)) return;
    let cancelled = false;
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const local = readStoredPreferences(detected);
    fetchRemotePreferences()
      .then((remote) => {
        if (cancelled) return;
        if (remote.timezone || remote.work_start || remote.locale) {
          // Already set up elsewhere: adopt those settings silently.
          const merged = savePreferences(mergeRemotePreferences(local, remote));
          markOnboarded();
          onComplete?.(merged);
          return;
        }
        setPrefs({ ...local, timezone: local.timezone || detected });
        setOpen(true);
      })
      .catch(() => {
        /* offline or signed out: try again on the next visit */
      });
    return () => {
      cancelled = true;
    };
    // Runs once per mount; locale/onComplete changes must not re-trigger it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const zones = useMemo(() => timeZones(prefs?.timezone ?? ""), [prefs?.timezone]);

  if (!prefs) return null;

  const hoursInvalid = prefs.workingHoursStart >= prefs.workingHoursEnd;

  // The active UI language is the source of truth; it can change after mount.
  const chooseLocale = (next: Locale) => setLocale(next);

  const finish = async () => {
    if (hoursInvalid) return;
    setSaving(true);
    const saved = savePreferences({ ...prefs, locale });
    try {
      await saveRemotePreferences(toRemotePreferences(saved));
    } catch {
      toast.error(t("onboarding.saveFailed"));
    } finally {
      setSaving(false);
    }
    markOnboarded();
    onComplete?.(saved);
    setOpen(false);
  };

  const skip = () => {
    markOnboarded();
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) skip(); }}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-xl bg-violet-100 dark:bg-violet-900/30">
            <Sparkles className="h-5 w-5 text-violet-600 dark:text-violet-300" />
          </div>
          <DialogTitle>{t("onboarding.title")}</DialogTitle>
          <DialogDescription>{t("onboarding.subtitle")}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-1">
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">{t("onboarding.language")}</legend>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t("onboarding.language")}>
              {(["id", "en"] as const).map((option) => (
                <Button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={locale === option}
                  variant={locale === option ? "default" : "outline"}
                  className="min-h-11 rounded-xl"
                  onClick={() => chooseLocale(option)}
                >
                  {option === "id" ? "Bahasa Indonesia" : "English"}
                </Button>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-2">
            <Label htmlFor="onboarding-timezone">{t("onboarding.timezone")}</Label>
            <select
              id="onboarding-timezone"
              className="h-11 rounded-xl border border-zinc-200 bg-transparent px-3 text-sm dark:border-zinc-800"
              value={prefs.timezone}
              onChange={(e) => setPrefs({ ...prefs, timezone: e.target.value })}
            >
              {zones.map((zone) => (
                <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>
              ))}
            </select>
          </div>

          <div className="grid gap-2">
            <span className="text-sm font-medium">{t("onboarding.workingHours")}</span>
            <div className="grid grid-cols-2 gap-2">
              <div className="grid gap-1">
                <Label htmlFor="onboarding-start" className="text-xs text-zinc-500">{t("onboarding.from")}</Label>
                <Input
                  id="onboarding-start"
                  type="time"
                  value={prefs.workingHoursStart}
                  onChange={(e) => setPrefs({ ...prefs, workingHoursStart: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="onboarding-end" className="text-xs text-zinc-500">{t("onboarding.to")}</Label>
                <Input
                  id="onboarding-end"
                  type="time"
                  value={prefs.workingHoursEnd}
                  aria-invalid={hoursInvalid}
                  onChange={(e) => setPrefs({ ...prefs, workingHoursEnd: e.target.value })}
                />
              </div>
            </div>
            <p className={`text-[11px] ${hoursInvalid ? "text-red-600" : "text-zinc-500"}`} role={hoursInvalid ? "alert" : undefined}>
              {hoursInvalid ? t("onboarding.invalidHours") : t("onboarding.workingHoursHint")}
            </p>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button type="button" variant="ghost" className="min-h-11 rounded-xl" onClick={skip} disabled={saving}>
            {t("onboarding.skip")}
          </Button>
          <Button type="button" className="min-h-11 rounded-xl" onClick={() => void finish()} disabled={saving || hoursInvalid}>
            {saving ? t("onboarding.saving") : t("onboarding.start")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
