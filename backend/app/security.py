import re
from datetime import datetime

from .external import iiac, kac
from .external.common import ExternalApiError
from .time_utils import KOREA_TIME, clock

KAC_AIRPORTS = {"GMP", "PUS", "CJU", "TAE", "CJJ"}
TERMINAL_NUMBERS = {"T1": 1, "T2": 2}
KAC_STAGES = (
    ("check-in", "A"),
    ("security", "B"),
    ("boarding", "C"),
)


def nonnegative_integer(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number >= 0 and number.is_integer():
        return int(number)
    return None


def operating_at(hours, observed_at):
    match = re.fullmatch(r"(\d{2}:\d{2})\s*[~～-]\s*(\d{2}:\d{2})", hours)
    if not match or not observed_at:
        return None
    start, end = match.groups()
    if start > end:
        return observed_at >= start or observed_at < end
    return start <= observed_at < end


def incheon_checkpoint(row, terminal):
    gate = re.fullmatch(r"DG(\d+)_([A-Z])", str(row.get("gateId") or ""))
    if not gate:
        return None
    number, section = gate.groups()
    label = f"{number}{section} 출국장"
    if terminal == "T1" and section in {"E", "W"}:
        side = "동편" if section == "E" else "서편"
        label = f"{number}번 출국장 {side}"
    timestamp = str(row.get("occurtime") or "")
    try:
        observed = datetime.strptime(timestamp, "%Y%m%d%H%M%S").replace(tzinfo=KOREA_TIME) if len(timestamp) == 14 else None
    except ValueError:
        observed = None
    observed_at = observed.strftime("%H:%M") if observed else None
    hours = str(row.get("operatingTime") or "").strip()
    operating = operating_at(hours, observed_at)
    return {
        "id": row["gateId"],
        "label": label,
        "observed_at": observed_at,
        "observed_timestamp": observed.isoformat() if observed else None,
        "operating_hours": hours or None,
        "operating": operating,
        "wait_minutes": nonnegative_integer(row.get("waitTime")) if operating else None,
        "waiting_people": nonnegative_integer(row.get("waitLength")) if operating else None,
    }


def domestic_security_status(code):
    rows = []
    for provider in (kac.congestion, kac.process_time):
        try:
            rows.append(next(iter(provider(code)), {}))
        except ExternalApiError:
            rows.append(None)
    if all(row is None for row in rows):
        raise ExternalApiError("Domestic security providers unavailable")

    congestion, process_time = (row or {} for row in rows)
    level_at = clock(congestion.get("PRC_HR"))
    duration_at = clock(process_time.get("PRC_HR"))
    operating = {"0": False, "1": True}.get(str(process_time.get("OPR_STS_CD", "")))
    stages = []
    for stage, field in KAC_STAGES:
        level = nonnegative_integer(congestion.get(f"CGDR_{field}_LVL")) if level_at else None
        seconds = nonnegative_integer(process_time.get(f"STY_TCT_AVG_{field}")) if operating and duration_at else None
        stages.append({"id": stage, "level": level or None, "duration_seconds": seconds or None})
    has_levels = any(stage["level"] is not None for stage in stages)
    has_durations = any(stage["duration_seconds"] is not None for stage in stages)
    if not has_levels and not has_durations:
        if any(row is None for row in rows):
            raise ExternalApiError("Domestic security measurements unavailable")
        return {"status": "unavailable", "source": "kac", "observed_at": duration_at or level_at, "operating": operating}

    return {
        "status": "ok",
        "source": "kac",
        "level": stages[1]["level"],
        "observed_at": level_at if has_levels else duration_at,
        "level_observed_at": level_at if has_levels else None,
        "duration_observed_at": duration_at if has_durations else None,
        "operating": operating,
        "stages": stages,
    }


def security_status(code, terminal, flight_type):
    if code == "ICN" and terminal in TERMINAL_NUMBERS:
        checkpoints = [
            checkpoint
            for row in iiac.departure_congestion(TERMINAL_NUMBERS[terminal])
            if (checkpoint := incheon_checkpoint(row, terminal))
        ]
        if checkpoints:
            return {"status": "ok", "source": "incheon", "checkpoints": checkpoints}
        return {"status": "unavailable"}

    if code in KAC_AIRPORTS and flight_type == "domestic":
        return domestic_security_status(code)

    return {"status": "unsupported"}
