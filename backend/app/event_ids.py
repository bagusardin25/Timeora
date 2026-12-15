import re
from datetime import date


_RECURRING_INSTANCE_SUFFIX = re.compile(r"_(\d{4}-\d{2}-\d{2})$")


def base_event_id(event_id: str) -> str:
    return _RECURRING_INSTANCE_SUFFIX.sub("", event_id)


def split_instance_id(event_id: str) -> tuple[str, date | None]:
    """``<series>_<YYYY-MM-DD>`` -> (series id, occurrence date); plain ids -> (id, None)."""
    match = _RECURRING_INSTANCE_SUFFIX.search(event_id)
    if not match:
        return event_id, None
    try:
        return event_id[: match.start()], date.fromisoformat(match.group(1))
    except ValueError:
        return event_id, None
