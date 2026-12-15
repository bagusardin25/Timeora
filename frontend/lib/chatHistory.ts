/**
 * Assistant chat history kept on this device, per account.
 *
 * Only the conversation is restored: old drafts lose their Confirm button
 * and clarification choices, so nothing decided days ago can be executed
 * from a stale bubble. History expires after a week and is wiped at
 * sign-out (see clearSession in lib/api.ts).
 */

const PREFIX = "timeora_chat:";
const VERSION = 1;
export const MAX_MESSAGES = 40;
const MAX_TEXT = 4000;
export const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type StoredMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  [key: string]: unknown;
};

/** Short, non-reversible key so the account id is not spelled out in storage. */
function ownerKey(owner: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < owner.length; i += 1) {
    hash ^= owner.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return PREFIX + (hash >>> 0).toString(36);
}

function sanitize<T extends StoredMessage>(message: T): T {
  const copy: Record<string, unknown> = { ...message, text: String(message.text ?? "").slice(0, MAX_TEXT) };
  delete copy.requestText; // clarification choices need it: drop them
  if (copy.actionState === "open") {
    delete copy.result; // an unconfirmed draft becomes plain text
    delete copy.actionState;
  }
  return copy as T;
}

export function loadChatHistory<T extends StoredMessage>(owner: string | null, now = Date.now()): T[] {
  if (!owner || typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(ownerKey(owner));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { v?: number; savedAt?: number; messages?: unknown };
    if (parsed.v !== VERSION || !Array.isArray(parsed.messages) || typeof parsed.savedAt !== "number") return [];
    if (now - parsed.savedAt > MAX_AGE_MS) {
      window.localStorage.removeItem(ownerKey(owner));
      return [];
    }
    return (parsed.messages as T[])
      .filter((m) => m && typeof m.id === "string" && (m.role === "user" || m.role === "assistant"))
      .slice(-MAX_MESSAGES)
      .map(sanitize);
  } catch {
    return [];
  }
}

export function saveChatHistory(owner: string | null, messages: StoredMessage[], now = Date.now()): void {
  if (!owner || typeof window === "undefined") return;
  try {
    if (messages.length === 0) {
      window.localStorage.removeItem(ownerKey(owner));
      return;
    }
    const payload = { v: VERSION, savedAt: now, messages: messages.slice(-MAX_MESSAGES) };
    window.localStorage.setItem(ownerKey(owner), JSON.stringify(payload));
  } catch {
    /* storage full or blocked: history just isn't kept */
  }
}

/** Remove every account's chat history from this device (sign-out). */
export function clearAllChatHistory(): void {
  if (typeof window === "undefined") return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key?.startsWith(PREFIX)) keys.push(key);
    }
    keys.forEach((key) => window.localStorage.removeItem(key));
  } catch {
    /* ignore */
  }
}
