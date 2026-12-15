import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchRemotePreferences, saveRemotePreferences } from "@/lib/api";
import { ONBOARDED_KEY, OnboardingDialog } from "./OnboardingDialog";

vi.mock("@/lib/api", () => ({
  fetchRemotePreferences: vi.fn(),
  saveRemotePreferences: vi.fn(),
}));

const fetchMock = vi.mocked(fetchRemotePreferences);
const saveMock = vi.mocked(saveRemotePreferences);

describe("OnboardingDialog", () => {
  beforeEach(() => {
    localStorage.clear();
    fetchMock.mockReset();
    saveMock.mockReset().mockResolvedValue({});
  });

  it("asks a new account for its settings and saves them to the account", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue({});
    const onComplete = vi.fn();
    render(<OnboardingDialog onComplete={onComplete} />);

    expect(await screen.findByText("Welcome to Timeora")).toBeVisible();
    await user.clear(screen.getByLabelText("From"));
    await user.type(screen.getByLabelText("From"), "08:00");
    await user.click(screen.getByRole("button", { name: "Start planning" }));

    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1));
    expect(saveMock.mock.calls[0][0]).toMatchObject({ work_start: "08:00", work_end: "17:00" });
    expect(localStorage.getItem(ONBOARDED_KEY)).toBe("1");
    expect(onComplete).toHaveBeenCalled();
  });

  it("blocks working hours that end before they start", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue({});
    render(<OnboardingDialog />);

    const to = await screen.findByLabelText("To");
    await user.clear(to);
    await user.type(to, "07:00");
    expect(screen.getByRole("alert")).toHaveTextContent("end time must be after");
    expect(screen.getByRole("button", { name: "Start planning" })).toBeDisabled();
  });

  it("stays hidden for an account that is already set up", async () => {
    fetchMock.mockResolvedValue({ timezone: "Asia/Jakarta", work_start: "07:00", work_end: "15:00" });
    const onComplete = vi.fn();
    render(<OnboardingDialog onComplete={onComplete} />);

    await waitFor(() => expect(onComplete).toHaveBeenCalled());
    expect(onComplete.mock.calls[0][0]).toMatchObject({ timezone: "Asia/Jakarta", workingHoursStart: "07:00" });
    expect(screen.queryByText("Welcome to Timeora")).toBeNull();
  });

  it("never asks again once done", () => {
    localStorage.setItem(ONBOARDED_KEY, "1");
    render(<OnboardingDialog />);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
