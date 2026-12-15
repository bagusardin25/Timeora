"use client";

import { Bell, ExternalLink, Mail, MapPin, Tag } from "lucide-react";

import { useI18n } from "@/components/i18n-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { gmailSearchUrl } from "@/lib/reminders";
import type { EventData } from "./EventDialog";

export function safeMeetingUrl(value?: string | null): string | null {
  if (!value) return null;
  const normalized = value.trim();
  if (!normalized || /\s/.test(normalized)) return null;
  let candidate = normalized;
  if (!candidate.includes("://")) {
    if (candidate.startsWith("//")) {
      candidate = `https:${candidate}`;
    } else {
      const host = candidate.split("/", 1)[0];
      if (!host.includes(".")) return null;
      candidate = `https://${candidate}`;
    }
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function formatPreviewDate(isoDate: string, locale: string): string {
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString(locale === "id" ? "id-ID" : "en-US", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export function EventPreview({ event }: { event: EventData }) {
  const { t, locale } = useI18n();
  const meetingUrl = safeMeetingUrl(event.location_url);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold text-foreground">{event.title}</p>
          <p className="text-xs text-muted-foreground">
            {formatPreviewDate(event.date, locale)} · {String(event.start_time ?? "").slice(0, 5)} ·{" "}
            {t("calendar.previewMinutes", { n: event.duration_minutes })}
          </p>
        </div>
        {event.priority === "important" ? <Badge variant="destructive">{t("calendar.previewImportant")}</Badge> : null}
      </div>

      {event.description ? <p className="text-sm leading-6 text-muted-foreground">{event.description}</p> : null}

      {event.tags.length ? (
        <div className="flex flex-wrap gap-1.5">
          <Tag aria-hidden="true" className="size-4 text-muted-foreground" />
          {event.tags.map((tag) => <Badge key={tag} variant="secondary">{tag}</Badge>)}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {meetingUrl ? (
          <Button variant="outline" size="sm" render={<a href={meetingUrl} target="_blank" rel="noreferrer" />}>
            <MapPin data-icon="inline-start" /> {t("calendar.previewJoin")} <ExternalLink data-icon="inline-end" />
          </Button>
        ) : null}
        <Button variant="outline" size="sm" render={<a href={gmailSearchUrl(event)} target="_blank" rel="noreferrer" />}>
          <Mail data-icon="inline-start" /> {t("calendar.previewGmail")}
        </Button>
      </div>

      {event.reminder_minutes !== null && event.reminder_minutes !== undefined ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Bell aria-hidden="true" className="size-4" />
          Remind me {event.reminder_minutes} minutes before
        </p>
      ) : null}
    </div>
  );
}
