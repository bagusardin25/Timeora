"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowLeft, Save, User, Clock, Shield, Trash2, Download } from "lucide-react";
import {
  DEFAULT_PREFERENCES,
  mergeRemotePreferences,
  readStoredPreferences,
  savePreferences,
  toRemotePreferences,
  type UserPreferences,
} from "@/lib/preferences";
import { changePassword, deleteAccount, exportIcs, fetchRemotePreferences, saveRemotePreferences } from "@/lib/api";
import { getTokenEmail } from "@/lib/session";
import { LanguageToggle } from "@/components/language-toggle";
import { useI18n } from "@/components/i18n-provider";
import { setStoredLocale } from "@/lib/i18n/storage";

export default function ProfilePage() {
  const router = useRouter();
  const { t, locale, setLocale } = useI18n();
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const handleChangePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (newPassword.length < 8) {
      setPasswordStatus({ ok: false, text: t("auth.passwordTooShort") });
      return;
    }
    setPasswordBusy(true);
    setPasswordStatus(null);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setPasswordStatus({ ok: true, text: t("profilePage.passwordChanged") });
    } catch (error: unknown) {
      setPasswordStatus({
        ok: false,
        text: error instanceof Error && error.message ? error.message : t("profilePage.passwordChangeFailed"),
      });
    } finally {
      setPasswordBusy(false);
    }
  };

  // Load preferences + user info
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) {
      router.replace("/login");
      return;
    }

    const email = getTokenEmail();
    // Profile data is sourced from browser-only token storage after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUserEmail(email);

    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const stored = readStoredPreferences(detected);
    setPreferences({ ...stored, locale });

    // Account preferences follow the user across devices; the browser copy
    // is a cache. A failed fetch leaves the local values in place.
    let cancelled = false;
    fetchRemotePreferences()
      .then((remote) => {
        if (cancelled) return;
        const merged = savePreferences(mergeRemotePreferences({ ...stored, locale }, remote));
        setPreferences(merged);
      })
      .catch((error: unknown) => console.warn("Could not load account preferences", error));
    return () => {
      cancelled = true;
    };
  }, [router, locale]);

  const handleChange = (key: keyof UserPreferences, value: string | number | boolean) => {
    setPreferences((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    setIsSaving(true);
    setMessage(null);

    try {
      const normalized = savePreferences({ ...preferences, locale });
      setPreferences(normalized);
      setStoredLocale(normalized.locale);
      setLocale(normalized.locale);
      await saveRemotePreferences(toRemotePreferences(normalized));
      setMessage(t("profile.saved"));
      setTimeout(() => setMessage(null), 2500);
    } catch {
      setMessage(t("profile.saveFailed"));
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportData = async () => {
    try {
      const blob = await exportIcs();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      try {
        a.href = url;
        a.download = "timeora-full-export.ics";
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
      } finally {
        a.remove();
        // Revoking synchronously can cancel the download in Safari.
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setMessage(t("profilePage.exportOk"));
    } catch {
      setMessage(t("profilePage.exportFail"));
    }
  };

  const handleDeleteAccount = async () => {
    if (!confirm(t("profilePage.deleteConfirm"))) {
      return;
    }
    try {
      // Server-side erasure of every event, integration, webhook and the login itself.
      await deleteAccount();
    } catch (error: unknown) {
      console.error("Account deletion failed", error);
      setMessage(error instanceof Error && error.message ? error.message : t("profilePage.deleteFailed"));
      return;
    }
    // Local-only data that belonged to this account.
    localStorage.removeItem("timeora_preferences");
    localStorage.removeItem("timeora_templates");
    localStorage.removeItem("timeora_category_presets");
    alert(t("profilePage.deleteDone"));
    router.push("/");
  };

  const handleBack = () => {
    router.push("/dashboard");
  };

  return (
    <div className="min-h-screen bg-[#fafbfc] dark:bg-zinc-950 flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200/60 dark:border-white/5 bg-white/80 dark:bg-zinc-950/80 backdrop-blur-2xl px-4 sm:px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={handleBack} className="rounded-xl">
            <ArrowLeft className="w-4 h-4 mr-2" />
            {t("profilePage.backDashboard")}
          </Button>
          <div className="flex items-center gap-2">
            <Image
              src="/logomark_lightmode.png"
              alt="Timeora Logo"
              width={474}
              height={403}
              className="block dark:hidden w-8 h-8 object-contain"
            />
            <Image
              src="/logomark.png"
              alt="Timeora Logo"
              width={627}
              height={502}
              className="hidden dark:block w-8 h-8 object-contain"
            />
            <div>
              <div className="type-title">{t("profilePage.title")}</div>
              <div className="text-[10px] text-slate-400 dark:text-zinc-500 -mt-0.5">Timeora</div>
            </div>
          </div>
        </div>

        <Button onClick={handleSave} disabled={isSaving} className="rounded-xl bg-violet-600 hover:bg-violet-700 text-white">
          <Save className="w-4 h-4 mr-2" />
          {isSaving ? t("profilePage.saving") : t("profilePage.saveChanges")}
        </Button>
      </header>

      <main className="flex-1 max-w-3xl mx-auto w-full px-4 sm:px-6 py-8 space-y-8">
        {message && (
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
            {message}
          </div>
        )}

        {/* Account Section */}
        <section className="rounded-3xl border border-slate-200/60 dark:border-white/10 bg-white/70 dark:bg-zinc-900/60 p-6 backdrop-blur">
          <div className="flex items-center gap-3 mb-5">
            <div className="p-2 rounded-xl bg-violet-100 dark:bg-violet-900/30">
              <User className="w-5 h-5 text-violet-600 dark:text-violet-400" />
            </div>
            <div>
              <h2 className="type-title text-lg">{t("profilePage.account")}</h2>
              <p className="text-sm text-slate-500 dark:text-zinc-400">{t("profilePage.accountHint")}</p>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <Label className="text-xs uppercase tracking-wider text-slate-500 dark:text-zinc-400">{t("profilePage.email")}</Label>
              <div className="mt-1.5 px-4 py-3 rounded-xl border bg-slate-50 dark:bg-zinc-800/50 text-sm font-medium">
                {userEmail || "—"}
              </div>
            </div>

            <form onSubmit={handleChangePassword} aria-labelledby="change-password-heading">
              <p id="change-password-heading" className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                {t("profilePage.changePassword")}
              </p>
              <div className="mt-1.5 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                <Input
                  id="current-password"
                  type="password"
                  autoComplete="current-password"
                  aria-label={t("profilePage.currentPassword")}
                  placeholder={t("profilePage.currentPassword")}
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  required
                />
                <Input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  aria-label={t("profilePage.newPassword")}
                  aria-describedby="new-password-hint"
                  placeholder={t("profilePage.newPassword")}
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  required
                />
                <Button type="submit" variant="outline" className="rounded-xl" disabled={passwordBusy}>
                  {t("profilePage.update")}
                </Button>
              </div>
              <p id="new-password-hint" className="text-[11px] text-slate-400 dark:text-zinc-500 mt-1">
                {t("profilePage.passwordHint")}
              </p>
              {passwordStatus && (
                <p
                  role="status"
                  className={`mt-2 text-sm ${passwordStatus.ok ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}
                >
                  {passwordStatus.text}
                </p>
              )}
            </form>
          </div>
        </section>

        {/* Preferences Section */}
        <section className="rounded-3xl border border-slate-200/60 dark:border-white/10 bg-white/70 dark:bg-zinc-900/60 p-6 backdrop-blur">
          <div className="flex items-center gap-3 mb-5">
            <div className="p-2 rounded-xl bg-indigo-100 dark:bg-indigo-900/30">
              <Clock className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            </div>
            <div>
              <h2 className="type-title text-lg">{t("profilePage.preferences")}</h2>
              <p className="text-sm text-slate-500 dark:text-zinc-400">{t("profilePage.preferencesHint")}</p>
            </div>
          </div>

          <div className="mb-6 rounded-xl border border-slate-200/70 bg-slate-50/80 p-4 dark:border-white/10 dark:bg-zinc-800/40">
            <Label className="text-xs uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              {t("profile.language")}
            </Label>
            <p className="mt-1 mb-3 text-[11px] text-slate-400 dark:text-zinc-500">
              {t("profile.languageHint")}
            </p>
            <LanguageToggle />
          </div>

          <div className="grid gap-6">
            {/* Timezone */}
            <div>
              <Label className="text-xs uppercase tracking-wider text-slate-500 dark:text-zinc-400">{t("profilePage.timezone")}</Label>
              <Input
                value={preferences.timezone}
                onChange={(e) => handleChange("timezone", e.target.value)}
                className="mt-1.5"
                placeholder={t("profilePage.timezonePlaceholder")}
              />
              <p className="text-[11px] text-slate-400 dark:text-zinc-500 mt-1">{t("profilePage.timezoneHint")}</p>
            </div>

            {/* Default Duration */}
            <div>
              <Label className="text-xs uppercase tracking-wider text-slate-500 dark:text-zinc-400">{t("profilePage.defaultDuration")}</Label>
              <Input
                type="number"
                value={preferences.defaultDuration}
                onChange={(e) => handleChange("defaultDuration", parseInt(e.target.value) || 60)}
                className="mt-1.5 w-32"
                min={5}
                max={480}
              />
            </div>

            {/* Working Hours */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs uppercase tracking-wider text-slate-500 dark:text-zinc-400">{t("profilePage.workStart")}</Label>
                <Input
                  type="time"
                  value={preferences.workingHoursStart}
                  onChange={(e) => handleChange("workingHoursStart", e.target.value)}
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label className="text-xs uppercase tracking-wider text-slate-500 dark:text-zinc-400">{t("profilePage.workEnd")}</Label>
                <Input
                  type="time"
                  value={preferences.workingHoursEnd}
                  onChange={(e) => handleChange("workingHoursEnd", e.target.value)}
                  className="mt-1.5"
                />
              </div>
            </div>
            <p className="text-[11px] text-slate-400 dark:text-zinc-500 -mt-3">{t("profilePage.workHint")}</p>
            <label className="flex items-start gap-3 rounded-2xl border border-slate-200/70 dark:border-white/10 p-3 cursor-pointer">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-violet-600"
                checked={preferences.emailReminders}
                onChange={(e) => handleChange("emailReminders", e.target.checked)}
              />
              <span>
                <span className="block text-sm font-medium">{t("profilePage.emailReminders")}</span>
                <span className="block text-[11px] text-slate-500 dark:text-zinc-400">{t("profilePage.emailRemindersHint")}</span>
              </span>
            </label>
          </div>
        </section>

        {/* Data & Privacy */}
        <section className="rounded-3xl border border-slate-200/60 dark:border-white/10 bg-white/70 dark:bg-zinc-900/60 p-6 backdrop-blur">
          <div className="flex items-center gap-3 mb-5">
            <div className="p-2 rounded-xl bg-rose-100 dark:bg-rose-900/30">
              <Shield className="w-5 h-5 text-rose-600 dark:text-rose-400" />
            </div>
            <div>
              <h2 className="type-title text-lg">{t("profilePage.dataPrivacy")}</h2>
              <p className="text-sm text-slate-500 dark:text-zinc-400">{t("profilePage.dataPrivacyHint")}</p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl border p-4">
              <div>
                <div className="font-medium">{t("profilePage.exportAll")}</div>
                <div className="text-sm text-slate-500 dark:text-zinc-400">{t("profilePage.exportAllHint")}</div>
              </div>
              <Button variant="outline" onClick={handleExportData} className="rounded-xl">
                <Download className="w-4 h-4 mr-2" />
                {t("profilePage.export")}
              </Button>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-rose-200 dark:border-rose-900 p-4">
              <div>
                <div className="font-medium text-rose-600 dark:text-rose-400">{t("profilePage.deleteAccount")}</div>
                <div className="text-sm text-slate-500 dark:text-zinc-400">{t("profilePage.deleteAccountHint")}</div>
              </div>
              <Button variant="destructive" onClick={handleDeleteAccount} className="rounded-xl">
                <Trash2 className="w-4 h-4 mr-2" />
                {t("profilePage.deleteButton")}
              </Button>
            </div>
          </div>
        </section>

        <div className="text-center text-xs text-slate-400 dark:text-zinc-500 pt-4">
          {t("profilePage.localOnlyNote")}
        </div>
      </main>
    </div>
  );
}
