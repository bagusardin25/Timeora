import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/register",
}));

import { LocaleProvider } from "@/components/i18n-provider";
import RegisterPage from "./page";

function renderPage() {
  return render(
    <LocaleProvider>
      <RegisterPage />
    </LocaleProvider>,
  );
}

describe("RegisterPage", () => {
  beforeEach(() => {
    localStorage.clear();
    router.push.mockReset();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is fully translated in Indonesian and links the legal pages", () => {
    localStorage.setItem("timeora_locale", "id");
    renderPage();

    expect(screen.getByRole("heading", { name: "Buat akun" })).toBeVisible();
    expect(screen.getByText("Minimal 8 karakter.")).toBeVisible();
    expect(screen.queryByText(/simulation workspace/i)).toBeNull();
    expect(screen.getByRole("link", { name: "Ketentuan Layanan" })).toHaveAttribute("href", "/terms");
    expect(screen.getByRole("link", { name: "Kebijakan Privasi" })).toHaveAttribute("href", "/privacy");
  });

  it("sends the display name and blocks short passwords", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ access_token: "a", refresh_token: "r" }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    await user.type(screen.getByLabelText("Full name"), "Rina Putri");
    await user.type(screen.getByLabelText("Email"), "rina@example.com");
    await user.type(screen.getByLabelText("Password"), "short");
    await user.type(screen.getByLabelText("Confirm password"), "short");
    // Bypass the browser's minLength check to exercise our own guard.
    screen.getByLabelText("Password").removeAttribute("minLength");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Use at least 8 characters.")).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText("Password"));
    await user.clear(screen.getByLabelText("Confirm password"));
    await user.type(screen.getByLabelText("Password"), "long-enough-1");
    await user.type(screen.getByLabelText("Confirm password"), "long-enough-1");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    const body = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(body).toEqual({ email: "rina@example.com", password: "long-enough-1", name: "Rina Putri" });
    expect(router.push).toHaveBeenCalledWith("/dashboard");
  });

  it("shows FastAPI validation messages instead of [object Object]", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ detail: [{ msg: "value is not a valid email address" }] }), {
          status: 422,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    renderPage();

    await user.type(screen.getByLabelText("Full name"), "Rina");
    await user.type(screen.getByLabelText("Email"), "rina@example.com");
    await user.type(screen.getByLabelText("Password"), "long-enough-1");
    await user.type(screen.getByLabelText("Confirm password"), "long-enough-1");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByText("value is not a valid email address")).toBeVisible();
  });
});
