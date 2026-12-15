import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { searchEvents, type ApiEvent } from "@/lib/api";
import { EventSearchDialog } from "./EventSearchDialog";

vi.mock("@/lib/api", () => ({ searchEvents: vi.fn() }));

const RESULT: ApiEvent = {
  id: "e1",
  user_id: "u1",
  title: "Budget review",
  date: "2027-01-04",
  start_time: "09:00:00",
  duration_minutes: 30,
  description: "",
  priority: "normal",
  tags: [],
  recurrence_rule: "weekly",
};

describe("EventSearchDialog", () => {
  beforeEach(() => vi.mocked(searchEvents).mockReset());

  it("searches as you type and opens the chosen event", async () => {
    const user = userEvent.setup();
    vi.mocked(searchEvents).mockResolvedValue([RESULT]);
    const onSelect = vi.fn();
    const onOpenChange = vi.fn();
    render(<EventSearchDialog open onOpenChange={onOpenChange} onSelect={onSelect} />);

    await user.type(screen.getByRole("searchbox", { name: "Search events" }), "budget");
    const hit = await screen.findByRole("button", { name: /Budget review/ });
    expect(searchEvents).toHaveBeenLastCalledWith("budget");
    await user.click(hit);
    expect(onSelect).toHaveBeenCalledWith(RESULT);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("waits for two characters and says when nothing matches", async () => {
    const user = userEvent.setup();
    vi.mocked(searchEvents).mockResolvedValue([]);
    render(<EventSearchDialog open onOpenChange={vi.fn()} onSelect={vi.fn()} />);

    const box = screen.getByRole("searchbox", { name: "Search events" });
    await user.type(box, "b");
    await new Promise((r) => setTimeout(r, 300));
    expect(searchEvents).not.toHaveBeenCalled();
    await user.type(box, "x");
    await waitFor(() => expect(screen.getByText("No events match “bx”.")).toBeVisible());
  });
});
