import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PROXY_TARGET = (
  process.env.API_PROXY_TARGET ||
  process.env.NEXT_PUBLIC_API_PROXY_TARGET ||
  "http://127.0.0.1:8000/api"
).replace(/\/+$/, "");

/** Only what the API needs; cookies and other browser headers stay here. */
const FORWARDED_REQUEST_HEADERS = [
  "authorization",
  "content-type",
  "accept",
  "accept-language",
  // The user's IANA timezone, so "today" is computed in their day.
  "x-timezone",
  // Set by Vercel's edge to the real client IP; the API rate-limits on it.
  "x-forwarded-for",
  "x-real-ip",
];

/**
 * Response headers not to copy. Node's fetch has already decompressed the
 * body, so content-encoding/length from upstream would no longer be true.
 */
const DROPPED_RESPONSE_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "content-encoding",
  "content-length",
  "set-cookie",
]);

/** Generous ceiling; the API enforces its own, tighter limits. */
const MAX_PROXY_BODY_BYTES = 3 * 1024 * 1024;

function upstreamPath(segments: string[]): string | null {
  const safe: string[] = [];
  for (const segment of segments) {
    // Next has already percent-decoded segments: refuse anything that could
    // walk out of the /api prefix or smuggle a separator.
    if (!segment || segment === "." || segment === ".." || /[\\/]/.test(segment)) {
      return null;
    }
    safe.push(encodeURIComponent(segment));
  }
  return safe.join("/");
}

function errorResponse(status: number, detail: string): NextResponse {
  return NextResponse.json({ detail }, { status, headers: { "Cache-Control": "no-store" } });
}

async function proxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  const { path } = await context.params;
  const target = upstreamPath(path);
  if (target === null) {
    return errorResponse(400, "Invalid API path");
  }
  const targetUrl = `${PROXY_TARGET}/${target}${request.nextUrl.search}`;

  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  const init: RequestInit = {
    method: request.method,
    headers,
    redirect: "manual",
    // Keep under the browser's patience; the API's own timeouts are shorter.
    signal: AbortSignal.timeout(45_000),
  };

  if (request.method !== "GET" && request.method !== "HEAD") {
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (declared > MAX_PROXY_BODY_BYTES) {
      return errorResponse(413, "Request body too large");
    }
    const body = await request.arrayBuffer();
    if (body.byteLength > MAX_PROXY_BODY_BYTES) {
      return errorResponse(413, "Request body too large");
    }
    init.body = body;
  }

  try {
    const upstream = await fetch(targetUrl, init);
    const responseHeaders = new Headers();
    upstream.headers.forEach((value, key) => {
      if (!DROPPED_RESPONSE_HEADERS.has(key.toLowerCase())) {
        responseHeaders.set(key, value);
      }
    });
    // Per-user API data must never be cached by the browser or CDN.
    responseHeaders.set("Cache-Control", "no-store");

    return new NextResponse(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (error: unknown) {
    // Details (including the upstream host) go to server logs only.
    console.error("[backend-api] upstream request failed", {
      path: target,
      error: error instanceof Error ? error.message : String(error),
    });
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return errorResponse(
      timedOut ? 504 : 502,
      timedOut
        ? "The server took too long to respond. Please try again."
        : "The server is unavailable right now. Please try again.",
    );
  }
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
export const OPTIONS = proxy;
