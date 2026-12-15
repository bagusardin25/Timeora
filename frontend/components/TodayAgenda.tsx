"use client";

import { useEffect, useMemo, useState } from "react";
import { format, differenceInMinutes } from "date-fns";
import {
  Sun,
  Sunrise,
  Sunset,
  Moon,
  CalendarCheck2,
  Clock,
  ChevronRight,
  Sparkles,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { getCategoryConfig } from "@/lib/categories";
import type { EventInput } from "@fullcalendar/core";
import { useI18n } from "@/components/i18n-provider";
import { useShortcutLabel } from "@/lib/platform";

interface TodayAgendaProps {
  events: EventInput[];
  onEventClick?: (eventId: string) => void;
}

type TodayEvent = {
  id: string;
  title: string;
  start: Date;
  end: Date;
  category?: string | null;
  duration_minutes: number;
};

function getGreetingKey(hour: number): "agenda.goodNight" | "agenda.goodMorning" | "agenda.goodAfternoon" | "agenda.goodEvening" {
  if (hour < 6) return "agenda.goodNight";
  if (hour < 11) return "agenda.goodMorning";
  if (hour < 15) return "agenda.goodAfternoon";
  if (hour < 18) return "agenda.goodEvening";
  return "agenda.goodNight";
}

function GreetingIconView({ hour, className }: { hour: number; className?: string }) {
  if (hour < 6) return <Moon className={className} />;
  if (hour < 11) return <Sunrise className={className} />;
  if (hour < 15) return <Sun className={className} />;
  if (hour < 18) return <Sunset className={className} />;
  return <Moon className={className} />;
}

function formatTimeRange(start: Date, end: Date): string {
  return `${format(start, "HH:mm")} – ${format(end, "HH:mm")}`;
}

function dayBounds(day: Date): { start: Date; end: Date } {
  const start = new Date(day);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
}

function overlapsDay(start: Date, end: Date, day: Date): boolean {
  const bounds = dayBounds(day);
  return start < bounds.end && end > bounds.start;
}

export function TodayAgenda({ events, onEventClick }: TodayAgendaProps) {
  const { t, locale } = useI18n();
  const shortcutLabel = useShortcutLabel();
  const [now, setNow] = useState(new Date());

  const formatCountdown = (minutes: number): string => {
    if (minutes < 1) return t("agenda.startingNow");
    if (minutes < 60) return t("agenda.minutesLeft", { n: minutes });
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (mins === 0) return t("agenda.hoursLeft", { n: hours });
    return t("agenda.hoursMinutesLeft", { h: hours, m: mins });
  };

  // Tick every minute for countdown
  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(interval);
  }, []);

  const todayEvents = useMemo((): TodayEvent[] => {
    return events
      .filter((e) => {
        if (!e.start) return false;
        const raw = e.start;
        const start = raw instanceof Date ? raw : new Date(raw as string | number);
        if (Number.isNaN(start.getTime())) return false;
        const rawEnd = e.end;
        const ext = (e.extendedProps || {}) as Record<string, unknown>;
        const durationMinutes =
          typeof ext.duration_minutes === "number" && Number.isFinite(ext.duration_minutes)
            ? ext.duration_minutes
            : 60;
        const end = rawEnd
          ? rawEnd instanceof Date ? rawEnd : new Date(rawEnd as string | number)
          : new Date(start.getTime() + durationMinutes * 60_000);
        if (Number.isNaN(end.getTime())) return false;
        return overlapsDay(start, end, now);
      })
      .map((e) => {
        const rawS = e.start!;
        const start = rawS instanceof Date ? rawS : new Date(rawS as string | number);
        const ext = (e.extendedProps || {}) as Record<string, unknown>;
        const configuredDuration =
          typeof ext.duration_minutes === "number" && Number.isFinite(ext.duration_minutes)
            ? ext.duration_minutes
            : null;
        const rawE = e.end;
        const end = rawE
          ? rawE instanceof Date ? rawE : new Date(rawE as string | number)
          : new Date(start.getTime() + (configuredDuration ?? 60) * 60_000);
        return {
          id: e.id as string,
          title: e.title as string,
          start,
          end,
          category: ext.category as string | null | undefined,
          duration_minutes: configuredDuration ?? differenceInMinutes(end, start),
        };
      })
      .sort((a, b) => a.start.getTime() - b.start.getTime());
  }, [events, now]);

  const nextEvent = useMemo(() => {
    return todayEvents.find((e) => e.end > now);
  }, [todayEvents, now]);

  const minutesUntilNext = useMemo(() => {
    if (!nextEvent) return 0;
    const diff = differenceInMinutes(nextEvent.start, now);
    return Math.max(0, diff);
  }, [nextEvent, now]);

  const currentEvent = useMemo(() => {
    return todayEvents.find((e) => e.start <= now && e.end > now);
  }, [todayEvents, now]);

  const totalScheduledHours = useMemo(() => {
    return todayEvents.reduce((acc, e) => acc + e.duration_minutes, 0) / 60;
  }, [todayEvents]);

  const hour = now.getHours();
  const greeting = t(getGreetingKey(hour));
  const dateLocale = locale === "id" ? "id-ID" : "en-US";

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
      className="rounded-2xl bg-white/70 dark:bg-zinc-900/60 backdrop-blur-2xl border border-slate-200/60 dark:border-white/10 shadow-[0_8px_30px_-10px_rgba(0,0,0,0.05)] overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 pt-5 pb-3">
        <div className="flex items-center gap-2 mb-1">
          <GreetingIconView hour={hour} className="w-4 h-4 text-amber-500" />
          <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
            {greeting}
          </span>
        </div>
        <h2 className="type-title text-lg text-slate-800 dark:text-white">
          {now.toLocaleDateString(dateLocale, {
            weekday: "long",
            day: "numeric",
            month: "long",
          })}
        </h2>
        <div className="flex items-center gap-4 mt-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1">
            <CalendarCheck2 className="w-3.5 h-3.5" />
            {t("agenda.eventsCount", { count: todayEvents.length })}
          </span>
          <span className="flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" />
            {t("agenda.hoursScheduled", { hours: totalScheduledHours.toFixed(1) })}
          </span>
        </div>
      </div>

      {/* Current Event Banner */}
      <AnimatePresence>
        {currentEvent && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="mx-4 mb-2"
          >
            <div
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-violet-500/10 to-indigo-500/10 dark:from-violet-500/20 dark:to-indigo-500/20 border border-violet-200/50 dark:border-violet-800/30 cursor-pointer hover:from-violet-500/15 hover:to-indigo-500/15 transition-colors"
              onClick={() => onEventClick?.(currentEvent.id)}
            >
              <div className="relative flex-shrink-0">
                <div className="w-2 h-2 rounded-full bg-violet-500 animate-pulse" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-violet-600 dark:text-violet-400">
                  {t("agenda.happeningNow")}
                </p>
                <p className="text-sm font-semibold text-slate-800 dark:text-white truncate">
                  {currentEvent.title}
                </p>
              </div>
              <span className="text-[11px] text-violet-600 dark:text-violet-400 font-medium whitespace-nowrap">
                {t("agenda.endsAt", { time: format(currentEvent.end, "HH:mm") })}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Next Up Banner */}
      <AnimatePresence>
        {nextEvent && !currentEvent && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="mx-4 mb-2"
          >
            <div
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500/10 to-orange-500/10 dark:from-amber-500/20 dark:to-orange-500/20 border border-amber-200/50 dark:border-amber-800/30 cursor-pointer hover:from-amber-500/15 hover:to-orange-500/15 transition-colors"
              onClick={() => onEventClick?.(nextEvent.id)}
            >
              <Sparkles className="w-4 h-4 text-amber-500 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  {t("agenda.nextUp")}
                </p>
                <p className="text-sm font-semibold text-slate-800 dark:text-white truncate">
                  {nextEvent.title}
                </p>
              </div>
              <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium whitespace-nowrap">
                {formatCountdown(minutesUntilNext)}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Event List */}
      <div className="px-4 pb-4">
        {todayEvents.length === 0 ? (
          <div className="text-center py-6 text-slate-400 dark:text-slate-500">
            <CalendarCheck2 className="w-8 h-8 mx-auto mb-2 opacity-40" />
            <p className="text-sm font-medium">{t("agenda.noEventsToday")}</p>
            <p className="text-xs mt-0.5">{t("agenda.scheduleHint", { shortcut: shortcutLabel })}</p>
          </div>
        ) : (
          <div className="space-y-1">
            {todayEvents.map((event, idx) => {
              const cat = getCategoryConfig(event.category);
              const isPast = event.end < now;
              const isCurrent = event.start <= now && event.end > now;

              return (
                <motion.div
                  key={event.id}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: idx * 0.05 }}
                  onClick={() => onEventClick?.(event.id)}
                  className={`group flex items-center gap-3 px-3 py-2.5 rounded-xl cursor-pointer transition-all hover:bg-slate-50 dark:hover:bg-white/5 ${
                    isCurrent ? "bg-violet-50/50 dark:bg-violet-950/20" : ""
                  }`}
                >
                  {/* Category dot — hollow once the event is behind you */}
                  <div className={`w-2 h-2 rounded-full flex-shrink-0 ${
                    isPast ? "ring-1 ring-inset ring-slate-400 dark:ring-slate-500" : cat.dot
                  } ${
                    isCurrent ? "animate-pulse ring-2 ring-violet-300 dark:ring-violet-700" : ""
                  }`} />

                  {/* Content.
                      A finished meeting is not a cancelled one, so no strikethrough —
                      and the old opacity-50 + slate-400 stack put the title at 1.54:1.
                      Past events now read as muted but legible (4.76:1 / 6.91:1). */}
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-medium truncate ${
                      isPast
                        ? "text-slate-500 dark:text-slate-400"
                        : "text-slate-700 dark:text-slate-200"
                    }`}>
                      {event.title}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {formatTimeRange(event.start, event.end)}
                      <span className="mx-1">·</span>
                      {event.duration_minutes}m
                    </p>
                  </div>

                  <ChevronRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 opacity-0 group-hover:opacity-100 transition-opacity" />
                </motion.div>
              );
            })}
          </div>
        )}
      </div>
    </motion.div>
  );
}
