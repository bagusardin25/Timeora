'use client' // Error boundaries must be Client Components

/**
 * Replaces the root layout when it fails, so it brings its own <html>/<body>
 * and inline styles (global CSS is not loaded here).
 */
export default function GlobalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  console.error("Unhandled root error", error);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
          fontFamily: "system-ui, sans-serif",
          textAlign: "center",
          padding: 24,
        }}
      >
        <title>Timeora — something went wrong</title>
        <h2 style={{ margin: 0 }}>Something went wrong · Terjadi kesalahan</h2>
        <p style={{ margin: 0, maxWidth: 420, color: "#64748b" }}>
          Your calendar data is safe. Please try again.
        </p>
        <button
          type="button"
          onClick={() => retry()}
          style={{
            padding: "8px 16px",
            borderRadius: 8,
            border: "1px solid #cbd5e1",
            background: "#0f172a",
            color: "#fff",
            cursor: "pointer",
          }}
        >
          Try again · Coba lagi
        </button>
      </body>
    </html>
  );
}
