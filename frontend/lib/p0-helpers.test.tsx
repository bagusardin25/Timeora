import { render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/components/i18n-provider";
import { LegalPage } from "@/components/LegalPage";
import { fetchApi, userTimezone } from "./api";
import { useShortcutLabel } from "./platform";

describe("userTimezone / X-Timezone", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("prefers the profile timezone, else the browser zone", () => {
    expect(userTimezone()).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    localStorage.setItem("timeora_preferences", JSON.stringify({ timezone: "America/New_York" }));
    expect(userTimezone()).toBe("America/New_York");
  });

  it("is sent with every API request", async () => {
    localStorage.setItem("timeora_preferences", JSON.stringify({ timezone: "Asia/Makassar" }));
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    await fetchApi("/events");

    const headers = new Headers((fetchMock.mock.calls[0][1] as RequestInit).headers);
    expect(headers.get("X-Timezone")).toBe("Asia/Makassar");
  });
});

describe("useShortcutLabel", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows Ctrl K off Apple platforms and ⌘K on them", () => {
    vi.stubGlobal("navigator", { ...navigator, platform: "Win32", userAgent: "Windows NT 10.0", userAgentData: undefined });
    expect(renderHook(() => useShortcutLabel()).result.current).toBe("Ctrl K");
    vi.stubGlobal("navigator", { ...navigator, platform: "MacIntel", userAgent: "Macintosh", userAgentData: undefined });
    expect(renderHook(() => useShortcutLabel()).result.current).toBe("⌘K");
  });
});

describe("LegalPage", () => {
  beforeEach(() => localStorage.clear());

  it("renders the privacy policy in English with the processors listed", () => {
    render(
      <LocaleProvider>
        <LegalPage kind="privacy" />
      </LocaleProvider>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Privacy Policy" })).toBeVisible();
    expect(screen.getByText(/Supabase — database and authentication/)).toBeVisible();
    expect(screen.getByText(/sent to a third-party AI provider/)).toBeVisible();
  });

  it("renders the terms in Indonesian", () => {
    localStorage.setItem("timeora_locale", "id");
    render(
      <LocaleProvider>
        <LegalPage kind="terms" />
      </LocaleProvider>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Ketentuan Layanan" })).toBeVisible();
  });
});
