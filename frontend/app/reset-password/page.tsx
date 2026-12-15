"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { AuthCard } from "@/components/AuthCard";
import { useI18n } from "@/components/i18n-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { resetPassword } from "@/lib/api";

const MIN_PASSWORD_LENGTH = 8;

/**
 * Reads the recovery token from the reset link: Supabase puts it in the URL
 * fragment (#access_token=…&type=recovery), local dev mode in ?token=. The
 * URL is then cleaned so the token does not stay in history or get shared.
 */
function readResetToken(): { token: string | null; expired: boolean } {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const query = new URLSearchParams(window.location.search);
  const expired = Boolean(hash.get("error") || hash.get("error_code"));
  const token = (hash.get("type") === "recovery" && hash.get("access_token")) || query.get("token");
  if (window.location.hash || query.has("token")) {
    window.history.replaceState(null, "", window.location.pathname);
  }
  return { token, expired };
}

export default function ResetPasswordPage() {
  const { t } = useI18n();
  const [token, setToken] = useState<string | null>(null);
  const [linkState, setLinkState] = useState<"checking" | "ok" | "invalid">("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const { token: found, expired } = readResetToken();
    // The token only exists in the browser URL, so it is read after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToken(found);
    setLinkState(found && !expired ? "ok" : "invalid");
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(t("auth.passwordTooShort"));
      return;
    }
    if (password !== confirm) {
      setError(t("auth.passwordsMismatch"));
      return;
    }
    setLoading(true);
    setError("");
    try {
      await resetPassword(token ?? "", password);
      setDone(true);
    } catch (err: unknown) {
      setError(err instanceof Error && err.message ? err.message : t("auth.resetFailed"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard title={t("auth.resetTitle")} subtitle={t("auth.resetSubtitle")}>
      {linkState === "invalid" && (
        <div className="space-y-4 text-center">
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">{t("auth.resetLinkInvalid")}</p>
          <Link href="/forgot-password" className="text-sm font-semibold text-primary hover:underline">
            {t("auth.requestNewLink")}
          </Link>
        </div>
      )}
      {linkState === "ok" && done && (
        <div className="space-y-4 text-center">
          <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{t("auth.resetDone")}</p>
          <Link href="/login" className="text-sm font-semibold text-primary hover:underline">
            {t("auth.signIn")}
          </Link>
        </div>
      )}
      {linkState === "ok" && !done && (
        <form onSubmit={submit} className="space-y-5">
          {error && (
            <p role="alert" className="rounded-lg border border-red-100 bg-red-50 p-3 text-center text-sm text-red-600 dark:border-red-900 dark:bg-red-950/30 dark:text-red-400">
              {error}
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="new-password" className="ml-1 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-zinc-400">
              {t("profilePage.newPassword")}
            </Label>
            <Input
              id="new-password"
              type="password"
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              aria-describedby="reset-password-hint"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="h-11 rounded-xl"
            />
            <p id="reset-password-hint" className="ml-1 text-[12px] text-slate-500 dark:text-zinc-400">
              {t("auth.passwordHint")}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirm-password" className="ml-1 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-zinc-400">
              {t("auth.confirmPassword")}
            </Label>
            <Input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
              className="h-11 rounded-xl"
            />
          </div>
          <Button type="submit" disabled={loading} className="h-11 w-full rounded-xl">
            {t("auth.saveNewPassword")}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
