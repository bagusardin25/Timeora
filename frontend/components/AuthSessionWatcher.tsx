"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

const PUBLIC_PATHS = new Set(["/", "/login", "/register", "/privacy", "/terms", "/forgot-password", "/reset-password"]);

export function AuthSessionWatcher() {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const handleAuthExpired = () => {
      localStorage.removeItem("token");
      localStorage.removeItem("refresh_token");
      if (!PUBLIC_PATHS.has(pathname || "/")) {
        router.replace("/login");
      }
    };

    // Another tab signed out (or cleared storage): follow it here too.
    const handleStorage = (event: StorageEvent) => {
      const signedOut = event.key === null || (event.key === "token" && event.newValue === null);
      if (signedOut && !localStorage.getItem("token")) {
        handleAuthExpired();
      }
    };

    window.addEventListener("timeora:auth-expired", handleAuthExpired);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("timeora:auth-expired", handleAuthExpired);
      window.removeEventListener("storage", handleStorage);
    };
  }, [router, pathname]);

  return null;
}
