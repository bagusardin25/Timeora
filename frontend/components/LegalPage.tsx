"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { useI18n } from "@/components/i18n-provider";
import { LanguageToggle } from "@/components/language-toggle";
import { LEGAL_DOCUMENTS, LEGAL_UPDATED } from "@/lib/legal";

/** Renders the Privacy Policy or Terms in the user's language. */
export function LegalPage({ kind }: { kind: "privacy" | "terms" }) {
  const { locale, t } = useI18n();
  const doc = LEGAL_DOCUMENTS[kind][locale];
  const updated = new Date(`${LEGAL_UPDATED}T00:00:00`).toLocaleDateString(locale === "id" ? "id-ID" : "en-US", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 dark:bg-zinc-950 dark:text-zinc-100">
      <div className="mx-auto max-w-3xl px-5 py-10 sm:py-14">
        <div className="mb-8 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg py-2 text-sm font-medium text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            <ArrowLeft className="h-4 w-4" />
            {t("auth.backHome")}
          </Link>
          <LanguageToggle compact />
        </div>

        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{doc.title}</h1>
        <p className="mt-2 text-sm text-slate-500 dark:text-zinc-400">
          {doc.updatedLabel}: <time dateTime={LEGAL_UPDATED}>{updated}</time>
        </p>
        <p className="mt-6 text-base leading-relaxed text-slate-700 dark:text-zinc-300">{doc.intro}</p>

        <div className="mt-8 space-y-8">
          {doc.sections.map((section) => (
            <section key={section.heading}>
              <h2 className="text-lg font-semibold">{section.heading}</h2>
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph} className="mt-2 leading-relaxed text-slate-700 dark:text-zinc-300">
                  {paragraph}
                </p>
              ))}
              {section.bullets && (
                <ul className="mt-2 list-disc space-y-1.5 pl-5 leading-relaxed text-slate-700 dark:text-zinc-300">
                  {section.bullets.map((bullet) => (
                    <li key={bullet}>{bullet}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        <nav className="mt-12 flex gap-6 border-t border-slate-200 pt-6 text-sm dark:border-zinc-800">
          <Link href="/privacy" className="text-primary hover:underline">{t("auth.privacy")}</Link>
          <Link href="/terms" className="text-primary hover:underline">{t("auth.terms")}</Link>
        </nav>
      </div>
    </main>
  );
}
