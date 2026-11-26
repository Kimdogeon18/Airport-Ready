from datetime import datetime, timedelta, timezone


KOREA_TIME = timezone(timedelta(hours=9))


def utc_for_database(value: datetime) -> datetime:
    """Keep UTC timestamps without timezone metadata in the database."""
    if value.tzinfo is None:
        return value
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def clock(value: str | int | None) -> str | None:
    """Normalize a provider's HHMM or H:MM value to HH:MM."""
    text = str(value or "").strip().replace(":", "")
    if len(text) not in (3, 4) or not text.isdecimal():
        return None
    text = text.zfill(4)
    if int(text[:2]) > 23 or int(text[2:]) > 59:
        return None
    return f"{text[:2]}:{text[2:]}"
