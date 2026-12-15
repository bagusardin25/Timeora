import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { GET, POST } from "./route";

function call(handler: typeof GET, path: string[], init?: ConstructorParameters<typeof NextRequest>[1]) {
  const request = new NextRequest(`http://localhost:3000/backend-api/${path.join("/")}`, init);
  return handler(request, { params: Promise.resolve({ path }) });
}

describe("backend-api proxy", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("refuses path segments that could leave the /api prefix", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    for (const path of [[".."], ["events", ".."], ["..", "docs"], ["a\\b"], ["a/b"]]) {
      const res = await call(GET, path);
      expect(res.status).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards only allow-listed headers", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await call(GET, ["events"], {
      headers: {
        authorization: "Bearer t",
        cookie: "session=secret",
        "x-forwarded-for": "203.0.113.5",
        "x-custom": "nope",
      },
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/events$/);
    const sent = new Headers((init as RequestInit).headers);
    expect(sent.get("authorization")).toBe("Bearer t");
    expect(sent.get("x-forwarded-for")).toBe("203.0.113.5");
    expect(sent.get("cookie")).toBeNull();
    expect(sent.get("x-custom")).toBeNull();
  });

  it("drops stale encoding headers and forces no-store", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("{}", { status: 200, headers: { "content-encoding": "gzip", "set-cookie": "a=b" } }),
      ),
    );

    const res = await call(GET, ["health"]);
    expect(res.headers.get("content-encoding")).toBeNull();
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("hides the upstream address when the API is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("connect ECONNREFUSED 10.0.0.7:8000")));

    const res = await call(GET, ["events"]);
    const body = await res.json();
    expect(res.status).toBe(502);
    expect(JSON.stringify(body)).not.toMatch(/10\.0\.0\.7|8000|ECONNREFUSED|http/);
  });

  it("rejects oversized bodies before forwarding", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const res = await call(POST, ["events"], {
      method: "POST",
      headers: { "content-length": String(10 * 1024 * 1024) },
      body: "{}",
    });
    expect(res.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
