import type { Metadata } from "next";

import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Terms of Service — Timeora",
  description: "The terms for using Timeora during the open beta.",
};

export default function TermsPage() {
  return <LegalPage kind="terms" />;
}
