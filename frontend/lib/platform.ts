"use client";

import { useSyncExternalStore } from "react";

function isApplePlatform(): boolean {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || nav.platform || nav.userAgent || "";
  return /mac|iphone|ipad|ipod/i.test(platform);
}

const subscribeNever = () => () => undefined;

/**
 * "⌘K" on Apple devices, "Ctrl K" elsewhere. The server snapshot is "⌘K" so
 * hydration matches; the client then switches to the real platform.
 */
export function useShortcutLabel(): string {
  return useSyncExternalStore(
    subscribeNever,
    () => (isApplePlatform() ? "⌘K" : "Ctrl K"),
    () => "⌘K",
  );
}
