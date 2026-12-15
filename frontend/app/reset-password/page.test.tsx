import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/reset-password",
}));

import ResetPasswordPage from "./page";
import ForgotPasswordPage from "../forgot-password/page";

function noContent() {
  return new Response(null, { status: 204 });
}

describe("ResetPasswordPage", () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, "", "/reset-password");
  });
  afterEach(() => vi.unstubAllGlobals());

  it("uses the recovery token from the link and removes it from the URL", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(noContent());
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState(null, "", "/reset-password#access_token=recovery-jwt&type=recovery&expires_in=3600");

    render(<ResetPasswordPage />);
    expect(window.location.hash).toBe("");

    await user.type(await screen.findByLabelText("New password"), "brand-new-pass");
    await user.type(screen.getByLabelText("Confirm password"), "brand-new-pass");
    await user.click(screen.getByRole("button", { name: "Save new password" }));

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/auth/reset-password");
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ token: "recovery-jwt", new_password: "brand-new-pass" });
    expect(await screen.findByText(/password has been changed/i)).toBeVisible();
  });

  it("explains an expired link instead of showing the form", async () => {
    window.history.replaceState(null, "", "/reset-password#error=access_denied&error_code=otp_expired");
    render(<ResetPasswordPage />);
    expect(await screen.findByText(/invalid or has expired/i)).toBeVisible();
    expect(screen.getByRole("link", { name: "Request a new link" })).toHaveAttribute("href", "/forgot-password");
  });

  it("accepts the local-dev ?token= form", async () => {
    window.history.replaceState(null, "", "/reset-password?token=local-reset-token");
    render(<ResetPasswordPage />);
    expect(await screen.findByLabelText("New password")).toBeVisible();
    expect(window.location.search).toBe("");
  });
});

describe("ForgotPasswordPage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("always shows the same confirmation", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ detail: "ok" }), { status: 202, headers: { "Content-Type": "application/json" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<ForgotPasswordPage />);

    await user.type(screen.getByLabelText("Email"), "rina@example.com");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));

    expect(await screen.findByText(/reset link is on its way/i)).toBeVisible();
    expect(JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body))).toEqual({ email: "rina@example.com" });
  });
});
