import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deleteAccount, fetchApi, signOut } from "./api";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("session resilience", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("token", "expired-access");
    localStorage.setItem("refresh_token", "valid-refresh");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps the session when refresh hits a server error", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(401, { detail: "expired" }))
      .mockResolvedValueOnce(jsonResponse(503, { detail: "upstream down" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchApi("/events")).rejects.toMatchObject({ status: 503 });

    // A provider blip must not log out every user whose token just expired.
    expect(localStorage.getItem("token")).toBe("expired-access");
    expect(localStorage.getItem("refresh_token")).toBe("valid-refresh");
  });

  it("keeps the session when refresh fails at the network level", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(401, { detail: "expired" }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchApi("/events")).rejects.toMatchObject({ status: 503 });
    expect(localStorage.getItem("refresh_token")).toBe("valid-refresh");
  });

  it("still ends the session on a definitive refresh rejection", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(401, { detail: "expired" }))
      .mockResolvedValueOnce(jsonResponse(401, { detail: "revoked" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchApi("/events")).rejects.toMatchObject({ status: 401 });
    expect(localStorage.getItem("refresh_token")).toBeNull();
  });

  it("does not resurrect tokens when sign-out happens during a refresh", async () => {
    let releaseRefresh: (value: Response) => void = () => undefined;
    const fetchMock = vi.fn((url: string) => {
      if (String(url).includes("/auth/refresh")) {
        return new Promise<Response>((resolve) => {
          releaseRefresh = resolve;
        });
      }
      if (String(url).includes("/auth/logout")) return Promise.resolve(new Response(null, { status: 204 }));
      return Promise.resolve(jsonResponse(401, { detail: "expired" }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const pending = fetchApi("/events").catch(() => undefined);
    await vi.waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/auth/refresh"))).toBe(true));
    await signOut();
    releaseRefresh(jsonResponse(200, { access_token: "late-access", refresh_token: "late-refresh" }));
    await pending;

    expect(localStorage.getItem("token")).toBeNull();
    expect(localStorage.getItem("refresh_token")).toBeNull();
  });
});

describe("user-facing errors", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("formats FastAPI validation errors instead of [object Object]", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(422, { detail: [{ loc: ["body", "password"], msg: "String should have at least 8 characters" }] }),
      ),
    );

    await expect(fetchApi("/auth/register", { method: "POST", body: "{}" })).rejects.toThrow(
      "String should have at least 8 characters",
    );
  });

  it("never shows internal URLs or ports on network failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("connect ECONNREFUSED 127.0.0.1:8000")));

    let message = "";
    try {
      await fetchApi("/events");
    } catch (error: unknown) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).not.toMatch(/127\.0\.0\.1|:8000|backend-api|ECONNREFUSED/);
    expect(message).toMatch(/network/i);
  });
});

describe("account lifecycle", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("token", "access");
    localStorage.setItem("refresh_token", "refresh");
  });
  afterEach(() => vi.unstubAllGlobals());

  it("signs out on the server, then locally", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await signOut();

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/auth/logout");
    expect((init as RequestInit).method).toBe("POST");
    expect(new Headers((init as RequestInit).headers).get("Authorization")).toBe("Bearer access");
    expect(localStorage.getItem("token")).toBeNull();
    expect(localStorage.getItem("refresh_token")).toBeNull();
  });

  it("signs out locally even when the server is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));

    await signOut();

    expect(localStorage.getItem("token")).toBeNull();
  });

  it("deletes the account on the server before clearing the session", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await deleteAccount();

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/auth/me");
    expect((init as RequestInit).method).toBe("DELETE");
    expect(localStorage.getItem("token")).toBeNull();
  });

  it("keeps the session when account deletion fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(502, { detail: "Failed to delete account data" })));

    await expect(deleteAccount()).rejects.toThrow("Failed to delete account data");
    expect(localStorage.getItem("token")).toBe("access");
  });
});
