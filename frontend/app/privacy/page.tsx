import type { Metadata } from "next";

import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Privacy Policy — Timeora",
  description: "What Timeora stores, who processes it, and how to export or delete your data.",
};

export default function PrivacyPage() {
  return <LegalPage kind="privacy" />;
}
