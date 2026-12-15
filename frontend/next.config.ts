import type { NextConfig } from "next";

// API proxy is implemented as app/backend-api/[...path]/route.ts (not rewrites),
// so Authorization headers and errors are handled reliably on Windows/dev.

const isDev = process.env.NODE_ENV === "development";

/** Origin of an absolute NEXT_PUBLIC_API_URL, if the browser calls the API directly. */
function apiOrigin(): string | null {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (!configured || !/^https?:\/\//i.test(configured)) return null;
  try {
    return new URL(configured).origin;
  } catch {
    return null;
  }
}

/**
 * Content Security Policy.
 *
 * Tokens live in localStorage, so the policy's main job is limiting what an
 * injected script could do with them: connect-src/img-src/form-action only
 * allow this origin (plus the API), which blocks the usual exfiltration
 * channels. script-src still needs 'unsafe-inline' for Next's inline bootstrap
 * and next-themes; moving to nonces via proxy.ts is the next step.
 */
function contentSecurityPolicy(): string {
  const connect = ["'self'", apiOrigin(), isDev ? "ws: wss:" : null].filter(Boolean).join(" ");
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src ${connect}`,
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];
  if (!isDev) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy() },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Voice input needs the microphone on our own origin only.
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Local debugging only: avoid sticky caches of stale bundles. In
      // production the CDN may cache HTML and /public assets normally.
      ...(isDev
        ? [{ source: "/:path*", headers: [{ key: "Cache-Control", value: "no-store, must-revalidate" }] }]
        : []),
    ];
  },
};

export default nextConfig;
