import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createCalendarFeed, deleteCalendarFeed, getCalendarFeed } from "@/lib/api";
import { CalendarSubscriptionCard } from "./CalendarSubscriptionCard";

vi.mock("@/lib/api", () => ({
  getCalendarFeed: vi.fn(),
  createCalendarFeed: vi.fn(),
  deleteCalendarFeed: vi.fn(),
}));

const FEED = {
  url: "https://api.example.test/api/feeds/abc.ics",
  webcal_url: "webcal://api.example.test/api/feeds/abc.ics",
};

describe("CalendarSubscriptionCard", () => {
  beforeEach(() => {
    vi.mocked(getCalendarFeed).mockReset();
    vi.mocked(createCalendarFeed).mockReset().mockResolvedValue(FEED);
    vi.mocked(deleteCalendarFeed).mockReset().mockResolvedValue(undefined);
  });

  it("creates a link and offers one-click subscribe for each app", async () => {
    const user = userEvent.setup();
    vi.mocked(getCalendarFeed).mockResolvedValue({ url: null, webcal_url: null });
    render(<CalendarSubscriptionCard />);

    await user.click(await screen.findByRole("button", { name: "Create subscription link" }));
    expect(await screen.findByLabelText("Subscription link")).toHaveValue(FEED.url);
    expect(screen.getByRole("link", { name: "Add to Google Calendar" })).toHaveAttribute(
      "href",
      `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(FEED.webcal_url)}`,
    );
    expect(screen.getByRole("link", { name: "Open in Apple Calendar" })).toHaveAttribute("href", FEED.webcal_url);
  });

  it("asks before resetting, then can turn the link off", async () => {
    const user = userEvent.setup();
    vi.mocked(getCalendarFeed).mockResolvedValue(FEED);
    render(<CalendarSubscriptionCard />);

    await user.click(await screen.findByRole("button", { name: "Reset link" }));
    expect(screen.getByText(/stops working everywhere/)).toBeVisible();
    expect(createCalendarFeed).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Reset" }));
    await waitFor(() => expect(createCalendarFeed).toHaveBeenCalledTimes(1));

    await user.click(await screen.findByRole("button", { name: "Turn off" }));
    await waitFor(() => expect(deleteCalendarFeed).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("button", { name: "Create subscription link" })).toBeVisible();
  });
});
