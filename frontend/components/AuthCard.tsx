"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";

import { useI18n } from "@/components/i18n-provider";
import { LanguageToggle } from "@/components/language-toggle";

/** Shared shell for the small auth pages (forgot / reset password). */
export function AuthCard({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#f8fafc] dark:bg-zinc-950 px-4 py-10 text-slate-900 dark:text-zinc-100">
      <div className="absolute right-4 top-4">
        <LanguageToggle compact />
      </div>
      <div className="w-full max-w-[400px]">
        <div className="w-full bg-white dark:bg-zinc-900 rounded-2xl border border-slate-100 dark:border-zinc-800 p-8 sm:p-10 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
          <div className="text-center mb-6">
            <h1 className="type-title text-[22px] mb-1.5">{title}</h1>
            <p className="text-slate-500 dark:text-zinc-400 text-[14px]">{subtitle}</p>
          </div>
          {children}
        </div>
        <Link
          href="/login"
          className="mt-8 flex items-center justify-center gap-1.5 text-[13px] font-medium text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {t("auth.backToSignIn")}
        </Link>
      </div>
    </div>
  );
}
