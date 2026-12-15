/**
 * Video-call rooms that need no account or OAuth: a Jitsi Meet room is
 * created the moment someone opens its URL. The room name is random so it
 * cannot be guessed from the event title.
 */
const JITSI_BASE = "https://meet.jit.si";

export function newJitsiLink(random: () => string = defaultRandom): string {
  return `${JITSI_BASE}/Timeora-${random()}`;
}

function defaultRandom(): string {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  // 72 random bits, URL-safe and readable in a calendar entry.
  return Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 16);
}
