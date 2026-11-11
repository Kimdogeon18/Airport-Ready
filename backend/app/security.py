import re
from datetime import datetime

from .external import iiac, kac
from .flights import KOREA_TIME, clock

KAC_AIRPORTS = {"GMP", "PUS", "CJU", "TAE", "CJJ"}
TERMINAL_NUMBERS = {"T1": 1, "T2": 2}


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
        for row in kac.congestion(code):
            # A: 체크인 → 신분확인, B: 신분확인 → 보안검색, C: 보안검색 → 탑승.
            level = nonnegative_integer(row.get("CGDR_B_LVL"))
            observed_at = clock(row.get("PRC_HR"))
            if level and observed_at:
                return {"status": "ok", "source": "kac", "level": level, "observed_at": observed_at}
        return {"status": "unavailable"}

    return {"status": "unsupported"}
