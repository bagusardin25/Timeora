"use client";

import React, { useRef } from "react";
import FullCalendar from "@fullcalendar/react";
import idLocale from "@fullcalendar/core/locales/id";
import timeGridPlugin from "@fullcalendar/timegrid";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin, {
  type DateClickArg,
  type EventResizeDoneArg,
} from "@fullcalendar/interaction";
import { format } from "date-fns";
import type {
  EventClickArg,
  EventDropArg,
  EventInput,
  EventContentArg,
} from "@fullcalendar/core";
import { CATEGORY_OPTIONS, getCategoryConfig } from "@/lib/categories";
import { Plus, Filter, ChevronLeft, ChevronRight, ChevronDown, Calendar } from "lucide-react";
import { motion } from "framer-motion";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { useI18n } from "@/components/i18n-provider";
import { EventActions } from "./EventActions";
import { EventPreview } from "./EventPreview";
import { CategoryIcon } from "./CategoryIcon";
import type { EventData } from "./EventDialog";

interface WeeklyCalendarProps {
  events: EventInput[];
  onDateClick: (arg: DateClickArg) => void;
  onEventClick: (arg: EventClickArg) => void;
  onEventDrop: (arg: EventDropArg) => void;
  onEventResize: (arg: EventResizeDoneArg) => void;
  onDatesChange?: (from: string, to: string) => void;
  onAddEventClick?: () => void;
  onEventCategoryChange?: (eventId: string, category: string) => void;
  onEventEdit?: (eventId: string) => void;
  onEventDelete?: (event: EventData) => void;
  onEventAskAI?: (event: EventData) => void;
  /** Jump the calendar to this date (YYYY-MM-DD) whenever it changes. */
  focusDate?: string | null;
}

const UNCATEGORIZED_CATEGORY_KEY = "uncategorized";
const CATEGORY_KEYS = new Set(CATEGORY_OPTIONS.map((category) => category.key));
const ALL_CATEGORY_KEYS = [...CATEGORY_OPTIONS.map((category) => category.key), UNCATEGORIZED_CATEGORY_KEY];

const DEFAULT_CATEGORY_PRESETS: Record<string, string[]> = {
  "All": ALL_CATEGORY_KEYS,
  "Work": ["meeting", "focus"],
  "Focus": ["focus"],
  "Life": ["personal", "health", "social"],
};

/** Built-in presets keep stable storage keys but show translated labels. */
const DEFAULT_PRESET_LABEL_KEYS: Record<string, string> = {
  All: "calendar.presetAll",
  Work: "calendar.presetWork",
  Focus: "calendar.presetFocus",
  Life: "calendar.presetLife",
};

function eventStartMs(event: EventInput): number | null {
  const start = event.start;
  if (start instanceof Date) return start.getTime();
  if (typeof start === "string" || typeof start === "number") {
    const ms = new Date(start).getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

function normalizeCalendarCategory(category: unknown): string {
  if (typeof category !== "string") return UNCATEGORIZED_CATEGORY_KEY;
  const normalized = category.trim().toLowerCase();
  if (!normalized) return UNCATEGORIZED_CATEGORY_KEY;
  if (normalized === UNCATEGORIZED_CATEGORY_KEY) return UNCATEGORIZED_CATEGORY_KEY;
  return CATEGORY_KEYS.has(normalized) ? normalized : "other";
}

function normalizeSelectedCategories(categories: string[]): string[] {
  return Array.from(new Set(categories.map(normalizeCalendarCategory)));
}

function formatCalendarDate(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

/**
 * Where the time grid should be scrolled on first paint.
 *
 * One hour before the current time so "now" sits just below the top edge,
 * clamped into 07:00–17:00 so a late-night or very early session still lands
 * on the working day rather than on empty rows.
 */
function initialScrollTime(): string {
  const hour = new Date().getHours() - 1;
  const clamped = Math.min(Math.max(hour, 7), 17);
  return `${String(clamped).padStart(2, "0")}:00:00`;
}

function readCategoryPresets(): Record<string, string[]> {
  if (typeof window === "undefined") return DEFAULT_CATEGORY_PRESETS;

  try {
    const saved = localStorage.getItem("timeora_category_presets");
    if (!saved) return DEFAULT_CATEGORY_PRESETS;

    const parsed = JSON.parse(saved) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return DEFAULT_CATEGORY_PRESETS;
    }

    const validEntries = Object.entries(parsed).flatMap(([name, categories]) => {
      if (
        typeof name !== "string" ||
        !Array.isArray(categories) ||
        !categories.every((category) => typeof category === "string")
      ) {
        return [];
      }
      return [[name, normalizeSelectedCategories(categories)]] as Array<[string, string[]]>;
    });

    return validEntries.length ? Object.fromEntries(validEntries) : DEFAULT_CATEGORY_PRESETS;
  } catch {
    return DEFAULT_CATEGORY_PRESETS;
  }
}

function writeCategoryPresets(presets: Record<string, string[]>): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem("timeora_category_presets", JSON.stringify(presets));
  } catch {
    // Saving a filter view should not break the calendar when storage is full,
    // blocked, or unavailable in private browsing contexts.
  }
}


export function WeeklyCalendar({
  events,
  onDateClick,
  onEventClick,
  onEventDrop,
  onEventResize,
  onDatesChange,
  onAddEventClick,
  onEventCategoryChange,
  onEventEdit,
  onEventDelete,
  onEventAskAI,
  focusDate,
}: WeeklyCalendarProps) {
  const { t, locale } = useI18n();
  const calendarRef = useRef<FullCalendar>(null);
  // The range FullCalendar is showing; category counts describe only this.
  const [visibleRange, setVisibleRange] = React.useState<{ start: number; end: number } | null>(null);
  const categoryDragEventIdRef = useRef<string | null>(null);

  React.useEffect(() => {
    if (!focusDate) return;
    // FullCalendar re-renders with flushSync, which React refuses inside an
    // effect; run the jump as its own task.
    const id = window.setTimeout(() => calendarRef.current?.getApi().gotoDate(focusDate), 0);
    return () => window.clearTimeout(id);
  }, [focusDate]);

  // Render custom event content — defined inside the component so it can
  // access `categoryDragEventIdRef` as a fallback when FullCalendar's
  // interactionPlugin swallows the native HTML5 dataTransfer.
  const renderEventContent = React.useCallback((arg: EventContentArg) => {
    const ext = arg.event.extendedProps as Record<string, unknown>;
    const categoryKey = normalizeCalendarCategory(ext.category);
    const cat = getCategoryConfig(categoryKey);
    const isDayGrid = arg.view.type === "dayGridMonth";
    const eventId = arg.event.id as string;
    const eventData: EventData = {
      id: eventId,
      title: arg.event.title,
      date: arg.event.startStr.slice(0, 10),
      start_time: arg.event.start?.toTimeString().slice(0, 8) || "00:00:00",
      duration_minutes: Number(ext.duration_minutes || 60),
      participants: String(ext.participants || ""),
      recurrence_rule: (ext.recurrence_rule as string | null) || null,
      category: categoryKey === UNCATEGORIZED_CATEGORY_KEY ? null : categoryKey,
      description: String(ext.description || ""),
      location_url: (ext.location_url as string | null) || null,
      priority: (ext.priority as EventData["priority"]) || "normal",
      tags: Array.isArray(ext.tags) ? ext.tags as string[] : [],
      reminder_minutes: typeof ext.reminder_minutes === "number" ? ext.reminder_minutes : null,
    };

    const handleDragStart = (e: React.DragEvent) => {
      const target = e.currentTarget as HTMLElement;
      const width = target.getBoundingClientRect().width;
      const height = target.getBoundingClientRect().height;
      document.documentElement.style.setProperty('--dragged-event-width', `${width}px`);
      document.documentElement.style.setProperty('--dragged-event-height', `${height}px`);

      e.dataTransfer.setData("text/plain", eventId);
      e.dataTransfer.effectAllowed = "move";
      // Fallback: FullCalendar may consume dataTransfer, so persist in ref
      categoryDragEventIdRef.current = eventId;
    };

    const handleDragEnd = () => {
      document.documentElement.style.removeProperty('--dragged-event-width');
      document.documentElement.style.removeProperty('--dragged-event-height');
    };

    const content = isDayGrid ? (
        <div
          draggable
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          data-timeora-event-id={eventId}
          data-timeora-category={categoryKey}
          className="relative group flex items-center gap-1.5 px-1.5 py-0.5 overflow-hidden w-full min-w-0 max-w-full rounded cursor-grab active:cursor-grabbing"
        >
          <span
            className="w-1.5 h-1.5 rounded-full flex-shrink-0"
            style={{ backgroundColor: cat.calendarBg }}
          />
          <span className="text-[11px] font-semibold block min-w-0 flex-1 truncate whitespace-nowrap overflow-hidden text-ellipsis text-left pr-7 leading-tight">
            {arg.event.title}
          </span>
        </div>
      ) : (() => {
        const durationMin = Number(ext.duration_minutes || 60);
        const isLong = durationMin >= 60;
        const isMedium = durationMin >= 45;
        // Categories with light/bright backgrounds need dark text for contrast
        const lightBgCategories = new Set(["focus", "personal"]);
        const needsDarkText = lightBgCategories.has(categoryKey);
        const textClass = needsDarkText
          ? "text-gray-900"
          : "text-white";
        const subTextClass = needsDarkText
          ? "text-gray-700"
          : "text-white/80";

        return (
      <div
        draggable
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        data-timeora-event-id={eventId}
        data-timeora-category={categoryKey}
        className={`flex items-start gap-1.5 px-2 py-1.5 overflow-hidden h-full cursor-grab active:cursor-grabbing ${textClass}`}
      >
        <span className="mt-0.5 flex-shrink-0 leading-none select-none" aria-hidden="true">
          <CategoryIcon categoryKey={categoryKey} className="w-3.5 h-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold leading-tight whitespace-normal break-words line-clamp-3">
            {arg.event.title}
          </p>
          {arg.timeText && (
            <p className={`text-[11px] ${subTextClass} truncate`}>{arg.timeText}</p>
          )}
          {isLong && (
            <p className={`text-[11px] ${subTextClass} truncate mt-0.5`}>
              ⏱ {Math.floor(durationMin / 60)}h{durationMin % 60 > 0 ? ` ${durationMin % 60}m` : ""}
            </p>
          )}
          {isMedium && Boolean(ext.description) && (
            <p className={`text-[9px] ${subTextClass} truncate mt-1 italic`}>
              {String(ext.description).slice(0, 60)}
            </p>
          )}
        </div>
      </div>
        );
      })();

    return (
      <HoverCard>
        <HoverCardTrigger render={<div className="h-full w-full" />}>
          <EventActions
            event={eventData}
            onEdit={(event) => onEventEdit?.(event.id || "")}
            onAskAI={(event) => onEventAskAI?.(event)}
            onDelete={(event) => onEventDelete?.(event)}
          >
            {content}
          </EventActions>
        </HoverCardTrigger>
        <HoverCardContent side="right" className="w-80">
          <EventPreview event={eventData} />
        </HoverCardContent>
      </HoverCard>
    );
  }, [onEventAskAI, onEventDelete, onEventEdit]);
  const [isMobile, setIsMobile] = React.useState(false);
  const [currentView, setCurrentView] = React.useState("timeGridWeek");
  const [calendarTitle, setCalendarTitle] = React.useState("");
  const [selectedCategories, setSelectedCategories] = React.useState<string[]>(() => ALL_CATEGORY_KEYS);

  // Saved views / filter presets (localStorage)
  const [presets, setPresets] = React.useState<Record<string, string[]>>(readCategoryPresets);
  const [isNamingPreset, setIsNamingPreset] = React.useState(false);
  const [presetName, setPresetName] = React.useState("");
  const [filtersOpen, setFiltersOpen] = React.useState(false);

  const saveCurrentAsPreset = (name: string) => {
    const presetName = name.trim();
    if (!presetName) return;
    const newPresets = { ...presets, [presetName]: [...selectedCategories] };
    setPresets(newPresets);
    writeCategoryPresets(newPresets);
  };

  const applyPreset = (cats: string[]) => {
    setSelectedCategories(normalizeSelectedCategories(cats));
  };

  const handleCategoryDrop = (e: React.DragEvent, newCategory: string) => {
    e.preventDefault();
    e.stopPropagation();
    // Primary: native dataTransfer. Fallback: ref set during onDragStart.
    const eventId =
      e.dataTransfer.getData("text/plain") || categoryDragEventIdRef.current;
    categoryDragEventIdRef.current = null; // clear after use
    if (eventId && onEventCategoryChange) {
      onEventCategoryChange(eventId, newCategory);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  };

  React.useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 768;
      setIsMobile(mobile);
      if (calendarRef.current) {
        const api = calendarRef.current.getApi();
        if (mobile && api.view.type === 'timeGridWeek') {
          api.changeView('timeGridDay');
          setCurrentView('timeGridDay');
        } else if (!mobile && api.view.type === 'timeGridDay') {
          api.changeView('timeGridWeek');
          setCurrentView('timeGridWeek');
        }
      }
    };
    
    // Initial check
    handleResize();
    
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const toggleCategory = (categoryKey: string) => {
    setSelectedCategories(prev => {
      if (prev.includes(categoryKey)) {
        return prev.filter(c => c !== categoryKey);
      } else {
        return [...prev, categoryKey];
      }
    });
  };

  const filteredEvents = React.useMemo(() => {
    return events.filter(event => {
      const ext = (event.extendedProps || {}) as Record<string, unknown>;
      const category = normalizeCalendarCategory(ext.category);
      return selectedCategories.includes(category);
    });
  }, [events, selectedCategories]);

  // Count per category within the visible range only: the loaded set spans
  // weeks either side (plus expanded recurrences), so counting all of it
  // showed e.g. "Meetings 56" on a week with six meetings.
  const categoryCounts = React.useMemo(() => {
    const counts: Record<string, number> = {};
    events.forEach(event => {
      if (visibleRange) {
        const start = eventStartMs(event);
        if (start === null || start < visibleRange.start || start >= visibleRange.end) return;
      }
      const ext = (event.extendedProps || {}) as Record<string, unknown>;
      const category = normalizeCalendarCategory(ext.category);
      counts[category] = (counts[category] || 0) + 1;
    });
    return counts;
  }, [events, visibleRange]);

  // Programmatic calendar controls
  const handlePrev = () => calendarRef.current?.getApi().prev();
  const handleNext = () => calendarRef.current?.getApi().next();
  const handleToday = () => calendarRef.current?.getApi().today();
  const handleViewChange = (viewId: string) => {
    calendarRef.current?.getApi().changeView(viewId);
    setCurrentView(viewId);
  };

  const views = [
    { id: "dayGridMonth", labelKey: "calendar.viewMonth" },
    { id: "timeGridWeek", labelKey: "calendar.viewWeek" },
    { id: "timeGridDay", labelKey: "calendar.viewDay" },
  ];

  return (
    <div className="w-full flex flex-col h-full gap-5" data-testid="weekly-calendar">
      {/* Custom Premium Toolbar */}
      <div className="flex flex-col gap-3 sm:gap-4 pb-2 border-b border-slate-100 dark:border-white/5">
        {/* Top Row: Title and Prev/Next (Mobile only) */}
        <div className="flex items-center justify-between sm:hidden px-1">
          <h3 className="type-title text-base text-slate-800 dark:text-white shrink-0 select-none">
            {calendarTitle}
          </h3>
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-zinc-800 p-0.5 rounded-xl border border-slate-200/50 dark:border-white/5 shrink-0">
            <button
              type="button"
              onClick={handlePrev}
              className="flex min-h-11 min-w-11 items-center justify-center rounded-lg hover:bg-white dark:hover:bg-zinc-700 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
              aria-label={t("calendar.previousRange")}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              className="flex min-h-11 min-w-11 items-center justify-center rounded-lg hover:bg-white dark:hover:bg-zinc-700 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
              aria-label={t("calendar.nextRange")}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Action Row: Today, View Selector, Add Event */}
        <div className="flex flex-row items-center justify-between sm:justify-start gap-2 w-full">
          {/* Desktop Title & Prev/Next (Hidden on mobile) */}
          <div className="hidden sm:flex items-center gap-3 mr-auto">
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-zinc-800 p-0.5 rounded-xl border border-slate-200/50 dark:border-white/5 shrink-0">
              <button
                type="button"
                onClick={handlePrev}
                className="flex min-h-8 min-w-8 items-center justify-center rounded-lg hover:bg-white dark:hover:bg-zinc-700 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                aria-label={t("calendar.previousRange")}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                className="flex min-h-8 min-w-8 items-center justify-center rounded-lg hover:bg-white dark:hover:bg-zinc-700 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                aria-label={t("calendar.nextRange")}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <h3 className="type-title text-sm sm:text-base text-slate-800 dark:text-white shrink-0 select-none">
              {calendarTitle}
            </h3>
          </div>

          {/* Wrap on narrow screens instead of scrolling: the row used
              overflow-x-auto with a hidden scrollbar, which clipped the primary
              "Add Event" off the right edge with no affordance to reveal it. */}
          <div className="flex flex-wrap items-center justify-between gap-2 w-full sm:w-auto sm:flex-nowrap sm:justify-end">
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleToday}
                className="shrink-0 min-h-11 px-3 sm:min-h-8 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-600 dark:text-slate-300 border border-slate-200/50 dark:border-white/5 transition-colors cursor-pointer"
              >
                {t("calendar.today")}
              </button>
              <div className="flex shrink-0 bg-slate-100 dark:bg-zinc-800 p-0.5 rounded-xl border border-slate-200/50 dark:border-white/5 relative">
                {views.map((v) => {
                  const isActive = currentView === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => handleViewChange(v.id)}
                      className="relative min-h-11 px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer select-none sm:min-h-8"
                      style={{ color: isActive ? "var(--foreground)" : "var(--muted-foreground)" }}
                    >
                      {isActive && (
                        <motion.div
                          layoutId="activeViewIndicator"
                          className="absolute inset-0 bg-white dark:bg-zinc-700 rounded-lg shadow-sm z-0"
                          transition={{ type: "spring", stiffness: 380, damping: 30 }}
                        />
                      )}
                      <span className="relative z-10">{t(v.labelKey)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {onAddEventClick && (
              <button
                type="button"
                onClick={onAddEventClick}
                data-testid="calendar-add-event"
                className="flex shrink-0 min-h-11 sm:min-h-8 items-center justify-center gap-1.5 px-3 sm:px-4 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white rounded-xl text-xs font-semibold shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">{t("calendar.addEvent")}</span>
                <span className="inline sm:hidden">{t("calendar.addEventShort")}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Category filter bar.
          On phones the saved views + eight category chips stacked to roughly
          the height of the viewport, pushing the calendar itself below the
          fold. They collapse behind a disclosure there and stay inline from
          sm upward, where there is room for them. */}
      <button
        type="button"
        onClick={() => setFiltersOpen((open) => !open)}
        aria-expanded={filtersOpen}
        aria-controls="calendar-filter-bar"
        className="flex min-h-11 items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 sm:hidden dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
      >
        <Filter className="w-3.5 h-3.5" />
        {t("calendar.filters")}
        <span className="rounded-full bg-violet-100 px-1.5 py-0.5 text-[11px] font-bold text-violet-700 dark:bg-violet-950/50 dark:text-violet-300">
          {selectedCategories.length}/{ALL_CATEGORY_KEYS.length}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 transition-transform ${filtersOpen ? "rotate-180" : ""}`}
        />
      </button>

      <div
        id="calendar-filter-bar"
        className={`${filtersOpen ? "flex" : "hidden"} flex-col sm:flex xl:flex-row xl:items-center gap-4 pb-3 border-b border-slate-100 dark:border-white/5`}
      >
        {/* Saved Views / Presets */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-slate-400 dark:text-zinc-500 font-semibold mr-1">{t("calendar.views")}:</span>
          {Object.keys(presets).map((name) => (
            <button
              key={name}
              onClick={() => applyPreset(presets[name])}
              className="px-2.5 py-1 text-[11px] rounded-lg border bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 hover:bg-violet-50 dark:hover:bg-violet-950/30 transition-colors"
            >
              {DEFAULT_PRESET_LABEL_KEYS[name] ? t(DEFAULT_PRESET_LABEL_KEYS[name]) : name}
            </button>
          ))}
          {/* Inline rather than window.prompt(): the native dialog blocks the
              page, cannot be styled or translated, and is unreachable to some
              assistive tech. */}
          {isNamingPreset ? (
            <form
              className="flex items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                saveCurrentAsPreset(presetName);
                setPresetName("");
                setIsNamingPreset(false);
              }}
            >
              <input
                autoFocus
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setPresetName("");
                    setIsNamingPreset(false);
                  }
                }}
                aria-label={t("calendar.savedViewName")}
                placeholder={t("calendar.savedViewPlaceholder")}
                className="h-7 w-28 rounded-lg border border-violet-300 bg-white px-2 text-[11px] text-slate-700 outline-none dark:border-violet-800 dark:bg-zinc-900 dark:text-zinc-200"
              />
              <button
                type="submit"
                disabled={!presetName.trim()}
                className="rounded-lg px-2 py-1 text-[11px] font-semibold text-violet-600 disabled:opacity-40 dark:text-violet-400"
              >
                {t("calendar.save")}
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setIsNamingPreset(true)}
              className="px-2 py-1 text-[11px] text-violet-600 dark:text-violet-400 hover:text-violet-700 border border-dashed border-violet-300 dark:border-violet-800 rounded-lg"
            >
              + {t("calendar.save")}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs">
          <span className="text-slate-400 dark:text-zinc-500 font-semibold mr-1 flex items-center gap-1">
            <Filter className="w-3.5 h-3.5" /> {t("calendar.filter")}:
          </span>
          
          {CATEGORY_OPTIONS.map(cat => {
            const isActive = selectedCategories.includes(cat.key);
            const count = categoryCounts[cat.key] || 0;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => toggleCategory(cat.key)}
                onDragOver={handleDragOver}
                onDrop={(e) => handleCategoryDrop(e, cat.key)}
                className={`flex min-h-11 items-center gap-1.5 px-3 py-1.5 rounded-full border transition-all cursor-pointer font-medium hover:scale-[1.03] sm:min-h-8 ${
                  isActive
                    ? `${cat.bg} ${cat.text} ${cat.border}`
                    : "bg-slate-50 dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-400 dark:text-zinc-500 opacity-60 hover:opacity-100"
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${isActive ? cat.dot : "bg-slate-300 dark:bg-zinc-700"}`} />
                <span className="flex items-center gap-1.5"><CategoryIcon categoryKey={cat.key} className="w-3.5 h-3.5" /> {t(`categories.${cat.key}`)}</span>
                <span className="ml-0.5 px-1.5 py-0.5 bg-slate-900/10 dark:bg-white/20 rounded-full text-[11px] font-bold tabular-nums text-slate-700 dark:text-slate-100">
                  {count}
                </span>
              </button>
            );
          })}
          
          <button
            type="button"
            onClick={() => toggleCategory(UNCATEGORIZED_CATEGORY_KEY)}
            onDragOver={handleDragOver}
            onDrop={(e) => handleCategoryDrop(e, UNCATEGORIZED_CATEGORY_KEY)}
            className={`flex min-h-11 items-center gap-1.5 px-3 py-1.5 rounded-full border transition-all cursor-pointer font-medium hover:scale-[1.03] sm:min-h-8 ${
              selectedCategories.includes(UNCATEGORIZED_CATEGORY_KEY)
                ? "bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800"
                : "bg-slate-50 dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-400 dark:text-zinc-500 opacity-60 hover:opacity-100"
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${selectedCategories.includes(UNCATEGORIZED_CATEGORY_KEY) ? "bg-indigo-500" : "bg-slate-300 dark:bg-zinc-700"}`} />
            <span className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" /> {t("categories.uncategorized")}</span>
            <span className="ml-0.5 px-1.5 py-0.5 bg-slate-900/10 dark:bg-white/20 rounded-full text-[11px] font-bold tabular-nums text-slate-700 dark:text-slate-100">
              {categoryCounts[UNCATEGORIZED_CATEGORY_KEY] || 0}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (selectedCategories.length === ALL_CATEGORY_KEYS.length) {
                setSelectedCategories([]);
              } else {
                setSelectedCategories(ALL_CATEGORY_KEYS);
              }
            }}
            className="min-h-11 text-[11px] text-violet-600 dark:text-violet-400 hover:text-violet-800 dark:hover:text-violet-300 transition-colors ml-2 font-semibold cursor-pointer sm:min-h-8"
          >
            {selectedCategories.length === ALL_CATEGORY_KEYS.length ? t("calendar.clearAll") : t("calendar.selectAll")}
          </button>
        </div>
      </div>

      {/* Calendar Area - Robust height (no brittle 100vh calc) */}
      <div className="bg-transparent rounded-lg w-full flex flex-col min-h-[520px] h-[620px] max-w-full overflow-x-auto lg:h-[min(680px,calc(100dvh-240px))]">
        <FullCalendar
          ref={calendarRef}
          plugins={[timeGridPlugin, dayGridPlugin, interactionPlugin]}
          initialView={isMobile ? "timeGridDay" : "timeGridWeek"}
          headerToolbar={false} // Custom toolbar active instead
          slotMinTime="06:00:00"
          slotMaxTime="23:00:00"
          // The grid runs from 06:00 but almost nobody's day starts there, so
          // the default view was several empty rows with the real schedule
          // below the fold. Open one hour before now, clamped to working hours.
          scrollTime={initialScrollTime()}
          allDaySlot={false}
          editable={true}
          selectable={true}
          selectMirror={true}
          dayMaxEvents={currentView === "dayGridMonth" ? 3 : true}
          events={filteredEvents}
          dateClick={onDateClick}
          eventClick={onEventClick}
          eventDrop={onEventDrop}
          eventResize={onEventResize}
          eventDragStart={(info) => {
            const width = info.el.getBoundingClientRect().width;
            const height = info.el.getBoundingClientRect().height;
            document.documentElement.style.setProperty('--dragged-event-width', `${width}px`);
            document.documentElement.style.setProperty('--dragged-event-height', `${height}px`);
          }}
          eventDragStop={() => {
            document.documentElement.style.removeProperty('--dragged-event-width');
            document.documentElement.style.removeProperty('--dragged-event-height');
          }}
          eventContent={renderEventContent}
          datesSet={(arg) => {
            setCalendarTitle(arg.view.title);
            const start = arg.start.getTime();
            const end = arg.end.getTime();
            // Keep the same object when nothing changed, or datesSet → render →
            // datesSet would loop forever.
            setVisibleRange((prev) => (prev && prev.start === start && prev.end === end ? prev : { start, end }));
            if (onDatesChange) {
              const from = formatCalendarDate(arg.start);
              const to = formatCalendarDate(arg.end);
              onDatesChange(from, to);
            }
          }}
          height="100%"
          expandRows={true}
          nowIndicator={true}
          eventClassNames={() => {
            return `cursor-pointer transition-transform hover:scale-[1.02] shadow-sm !border-l-[4px]`;
          }}
          eventBackgroundColor="#94a3b8"
          eventBorderColor="#64748b"
          eventDidMount={(info) => {
            const ext = info.event.extendedProps as Record<string, unknown>;
            const categoryKey = normalizeCalendarCategory(ext.category);
            const cat = getCategoryConfig(categoryKey);
            info.el.style.backgroundColor = cat.calendarBg;
            info.el.style.borderColor = cat.calendarBorder;
            info.el.style.borderLeftColor = cat.calendarBorder;
            // Stable selectors for testing and drag fallback
            info.el.setAttribute("data-timeora-event-id", info.event.id);
            info.el.setAttribute(
              "data-timeora-category",
              categoryKey
            );
            if (info.event.title) {
              info.el.setAttribute("data-timeora-event-title", info.event.title);
              info.el.setAttribute("title", info.event.title);
            }
            // Priority data attribute for CSS styling
            const priority = (ext.priority as string) || "normal";
            info.el.setAttribute("data-timeora-priority", priority);
            // Prefer unique accessible name for Playwright get_by_role / link filters
            const anchor = info.el.matches("a")
              ? info.el
              : info.el.querySelector("a");
            if (anchor instanceof HTMLElement && info.event.title) {
              anchor.setAttribute("aria-label", info.event.title);
              anchor.setAttribute("data-timeora-event-title", info.event.title);
            }
          }}
          titleFormat={
            isMobile 
              ? { month: 'short', day: 'numeric' } 
              : { month: 'long', year: 'numeric', day: 'numeric' }
          }
          locale={locale === "id" ? idLocale : "en"}
          slotLabelFormat={
            locale === "id"
              ? { hour: '2-digit', minute: '2-digit', hour12: false }
              : { hour: 'numeric', minute: '2-digit', meridiem: 'short' }
          }
          dayCellDidMount={(arg) => {
            // Task #9: Count events on this day for busy-day CSS indicators
            const calApi = calendarRef.current?.getApi();
            if (!calApi) return;
            const dayStart = arg.date;
            const dayEnd = new Date(dayStart);
            dayEnd.setDate(dayEnd.getDate() + 1);
            const dayEvents = calApi.getEvents().filter((ev) => {
              const start = ev.start;
              if (!start) return false;
              return start >= dayStart && start < dayEnd;
            });
            const count = dayEvents.length;
            arg.el.setAttribute('data-event-count', String(count));
          }}
        />
      </div>
    </div>
  );
}
