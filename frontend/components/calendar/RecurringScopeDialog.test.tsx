import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { occurrenceDate } from "@/lib/eventIds";
import { RecurringScopeDialog } from "./RecurringScopeDialog";

describe("occurrenceDate", () => {
  it("reads the occurrence date from instance ids only", () => {
    expect(occurrenceDate("team_sync_2027-01-05")).toBe("2027-01-05");
    expect(occurrenceDate("3f2a-uuid")).toBeNull();
  });
});

describe("RecurringScopeDialog", () => {
  it("offers this-occurrence and whole-series choices", async () => {
    const user = userEvent.setup();
    const onChoose = vi.fn();
    render(<RecurringScopeDialog open mode="delete" onChoose={onChoose} onCancel={vi.fn()} />);

    expect(screen.getByText("Delete recurring event")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Only this event" }));
    await user.click(screen.getByRole("button", { name: "All events in the series" }));
    expect(onChoose.mock.calls).toEqual([["this"], ["all"]]);
  });
});
