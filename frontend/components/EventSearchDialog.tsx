"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays, Repeat, Search } from "lucide-react";

import { useI18n } from "@/components/i18n-provider";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { searchEvents, type ApiEvent } from "@/lib/api";

const MIN_QUERY = 2;
const DEBOUNCE_MS = 250;

type SearchState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; results: ApiEvent[] }
  | { status: "error" };

export function EventSearchDialog({
  open,
  onOpenChange,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (event: ApiEvent) => void;
}) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState("");
  const [state, setState] = useState<SearchState>({ status: "idle" });
  const sequence = useRef(0);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < MIN_QUERY) return;
    const id = ++sequence.current;
    const timer = setTimeout(() => {
      setState({ status: "loading" });
      searchEvents(trimmed)
        .then((results) => { if (id === sequence.current) setState({ status: "done", results }); })
        .catch(() => { if (id === sequence.current) setState({ status: "error" }); });
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const changeQuery = (value: string) => {
    setQuery(value);
    if (value.trim().length < MIN_QUERY) {
      sequence.current += 1; // drop any in-flight answer for the old query
      setState({ status: "idle" });
    }
  };

  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) changeQuery("");
  };

  const choose = (event: ApiEvent) => {
    onSelect(event);
    close(false);
  };

  const dateLabel = (event: ApiEvent) =>
    new Intl.DateTimeFormat(locale === "id" ? "id-ID" : "en-US", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(`${event.date}T00:00:00`));

  const results = state.status === "done" ? state.results : [];

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("search.title")}</DialogTitle>
          <DialogDescription>{t("search.hint")}</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" aria-hidden />
          <Input
            autoFocus
            type="search"
            value={query}
            onChange={(e) => changeQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && results[0]) {
                e.preventDefault();
                choose(results[0]);
              }
            }}
            placeholder={t("search.placeholder")}
            aria-label={t("search.title")}
            className="h-11 pl-9"
            maxLength={100}
          />
        </div>
        <div className="max-h-[50vh] min-h-16 overflow-y-auto" aria-live="polite">
          {state.status === "loading" ? (
            <p className="px-1 py-3 text-sm text-zinc-500">{t("search.searching")}</p>
          ) : state.status === "error" ? (
            <p className="px-1 py-3 text-sm text-red-600">{t("search.failed")}</p>
          ) : state.status === "done" && results.length === 0 ? (
            <p className="px-1 py-3 text-sm text-zinc-500">{t("search.empty", { query: query.trim() })}</p>
          ) : (
            <ul className="space-y-1">
              {results.map((event) => (
                <li key={event.id}>
                  <button
                    type="button"
                    onClick={() => choose(event)}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-zinc-100 focus-visible:bg-zinc-100 focus-visible:outline-none dark:hover:bg-zinc-800 dark:focus-visible:bg-zinc-800"
                  >
                    <CalendarDays className="h-4 w-4 shrink-0 text-violet-500" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{event.title}</span>
                      <span className="block text-xs text-zinc-500">
                        {dateLabel(event)} · {event.start_time.slice(0, 5).replace(":", locale === "id" ? "." : ":")}
                      </span>
                    </span>
                    {event.recurrence_rule ? (
                      <Repeat className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-label={t("search.repeats")} />
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
