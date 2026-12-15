'use client' // Error boundaries must be Client Components

import { useEffect } from "react";

/**
 * Route-level fallback: one malformed API response or render bug shows this
 * card instead of Next's blank "Application error" screen. Copy is bilingual
 * because providers above the boundary (i18n) may be what failed.
 */
export default function Error({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error("Unhandled UI error", error);
  }, [error]);

  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-6 text-center">
      <h2 className="text-lg font-semibold">Something went wrong · Terjadi kesalahan</h2>
      <p className="max-w-md text-sm text-muted-foreground">
        Your calendar data is safe. Try again, or reload the page if this keeps happening.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => retry()}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
        >
          Try again · Coba lagi
        </button>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-lg border border-border px-4 py-2 text-sm font-medium"
        >
          Reload · Muat ulang
        </button>
      </div>
    </main>
  );
}
