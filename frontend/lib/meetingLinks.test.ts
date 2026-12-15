import { describe, expect, it } from "vitest";

import { newJitsiLink } from "./meetingLinks";

describe("newJitsiLink", () => {
  it("builds a Jitsi room under a Timeora prefix", () => {
    expect(newJitsiLink(() => "abc123")).toBe("https://meet.jit.si/Timeora-abc123");
  });

  it("uses an unguessable, URL-safe room name each time", () => {
    const a = newJitsiLink();
    const b = newJitsiLink();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^https:\/\/meet\.jit\.si\/Timeora-[a-z0-9]{16}$/);
  });
});
