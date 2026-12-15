export function baseEventId(eventId: string): string {
  return eventId.replace(/_\d{4}-\d{2}-\d{2}$/, "");
}

/** Occurrence date of a recurring-instance id (`<series>_<YYYY-MM-DD>`), else null. */
export function occurrenceDate(eventId: string): string | null {
  const match = /_(\d{4}-\d{2}-\d{2})$/.exec(eventId);
  return match ? match[1] : null;
}
