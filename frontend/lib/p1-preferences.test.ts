import { describe, expect, it } from "vitest";

import { DEFAULT_PREFERENCES, mergeRemotePreferences, toRemotePreferences } from "./preferences";

describe("account preference sync", () => {
  it("maps local preferences to the API shape", () => {
    expect(
      toRemotePreferences({ ...DEFAULT_PREFERENCES, timezone: " ", defaultDuration: 45, locale: "id" }),
    ).toEqual({
      timezone: null,
      locale: "id",
      default_duration: 45,
      work_start: "09:00",
      work_end: "17:00",
      email_reminders: true,
    });
  });

  it("lets server values win and keeps local ones the server lacks", () => {
    const local = { ...DEFAULT_PREFERENCES, timezone: "Asia/Jakarta", defaultDuration: 30 };
    const merged = mergeRemotePreferences(local, { work_start: "07:30", default_duration: null, timezone: null });
    expect(merged.workingHoursStart).toBe("07:30");
    expect(merged.defaultDuration).toBe(30);
    expect(merged.timezone).toBe("Asia/Jakarta");
  });
});

describe("email reminder preference", () => {
  it("is on by default and round-trips through the account", async () => {
    const { normalizePreferences } = await import("@/lib/preferences");
    expect(normalizePreferences({}).emailReminders).toBe(true);
    const off = normalizePreferences({ emailReminders: false });
    expect(toRemotePreferences(off).email_reminders).toBe(false);
    expect(mergeRemotePreferences(DEFAULT_PREFERENCES, { email_reminders: false }).emailReminders).toBe(false);
    expect(mergeRemotePreferences(off, {}).emailReminders).toBe(false);
  });
});
