import { beforeEach, describe, expect, it } from "vitest";

import { MAX_AGE_MS, MAX_MESSAGES, clearAllChatHistory, loadChatHistory, saveChatHistory } from "./chatHistory";

describe("assistant chat history", () => {
  beforeEach(() => localStorage.clear());

  it("restores per account and never mixes accounts", () => {
    saveChatHistory("user-a", [{ id: "1", role: "user", text: "hi" }]);
    expect(loadChatHistory("user-a")).toEqual([{ id: "1", role: "user", text: "hi" }]);
    expect(loadChatHistory("user-b")).toEqual([]);
    expect(loadChatHistory(null)).toEqual([]);
  });

  it("keeps only the latest messages", () => {
    const many = Array.from({ length: MAX_MESSAGES + 5 }, (_, i) => ({ id: String(i), role: "user" as const, text: `m${i}` }));
    saveChatHistory("u", many);
    const restored = loadChatHistory("u");
    expect(restored).toHaveLength(MAX_MESSAGES);
    expect(restored.at(-1)?.text).toBe(`m${MAX_MESSAGES + 4}`);
  });

  it("turns stale drafts and clarifications into plain text", () => {
    saveChatHistory("u", [
      { id: "d", role: "assistant", text: "Create Gym at 7?", actionState: "open", result: { intent: "create" }, requestText: "gym 7" },
      { id: "c", role: "assistant", text: "Done", actionState: "confirmed", result: { intent: "create" } },
    ]);
    const [draft, done] = loadChatHistory("u");
    expect(draft).toEqual({ id: "d", role: "assistant", text: "Create Gym at 7?" });
    expect(done).toMatchObject({ actionState: "confirmed", result: { intent: "create" } });
  });

  it("expires after a week and is wiped at sign-out", () => {
    const start = 1_000_000;
    saveChatHistory("u", [{ id: "1", role: "user", text: "old" }], start);
    expect(loadChatHistory("u", start + MAX_AGE_MS + 1)).toEqual([]);

    saveChatHistory("u", [{ id: "1", role: "user", text: "x" }]);
    localStorage.setItem("token", "keep-me-out-of-this");
    clearAllChatHistory();
    expect(loadChatHistory("u")).toEqual([]);
    expect(localStorage.getItem("token")).toBe("keep-me-out-of-this");
  });
});
