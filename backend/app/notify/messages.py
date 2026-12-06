"""알림 종류별 제목·본문. 시각은 DB 에 UTC 로 있고, 출발 공항 시간대(airports.timezone)로 바꿔 보여 준다."""
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from app import settings
from app.models import NotificationSetting, Trip

TYPES = {"checkin": "온라인 체크인", "departure": "출발", "flight_change": "항공편 변경", "seat_reminder": "좌석 추천"}

# 온라인 체크인 시작: 출발 몇 시간 전부터인지 (항공사 공지 기준, 바뀌면 여기만 고친다)
CHECKIN_OPEN_HOURS = {"KE": 48, "YP": 24, "TW": 24}
DEFAULT_CHECKIN_OPEN_HOURS = 24


def local(dt: datetime | None, trip: Trip) -> str:
    if dt is None:
        return "미정"
    tzname = trip.departure_airport.timezone if getattr(trip, "departure_airport", None) else "Asia/Seoul"
    try:
        tz = ZoneInfo(tzname)
    except Exception:
        tz = timezone(timedelta(hours=9))
    return dt.replace(tzinfo=timezone.utc).astimezone(tz).strftime("%m월 %d일 %H:%M")


def notification_link(setting: NotificationSetting) -> str:
    base = settings.get("FRONTEND_URL", "http://localhost:5173").rstrip("/")
    # Resolve the owner and destination on the server; the URL contains no journey details.
    if setting.notification_id is None:
        return base + "/#inbox"
    return base + f"/#notification?notification_id={setting.notification_id}"


DESTINATIONS = {"checkin": "result", "departure": "departure", "seat_reminder": "seats", "flight_change": "result"}


def checkin_open_at(trip: Trip) -> datetime | None:
    if trip.departure_at is None:
        return None
    hours = CHECKIN_OPEN_HOURS.get((trip.airline_code or "").upper(), DEFAULT_CHECKIN_OPEN_HOURS)
    return trip.departure_at - timedelta(hours=hours)


def build(setting: NotificationSetting, extra: dict | None = None) -> dict:
    """{title, body, link} 를 만든다."""
    trip = setting.trip
    fn, dep = trip.flight_number, local(trip.departure_at, trip)
    where = " · ".join(x for x in [trip.departure_airport_code, trip.terminal and f"터미널 {trip.terminal}",
                                   trip.gate and f"게이트 {trip.gate}"] if x)
    t = setting.notification_type
    if t == "checkin":
        title = f"✈️ {fn} 온라인 체크인이 열렸어요"
        body = f"출발 {dep} ({where})\n지금 체크인하면 원하는 좌석을 고르기 쉬워요."
    elif t == "departure":
        plan = trip.travel_plan
        leave_at = plan.recommended_leave_at if plan and plan.recommended_leave_at else setting.scheduled_at
        leave = local(leave_at, trip) if leave_at else None
        title = f"🚗 {fn} 출발할 시간이에요"
        body = (f"권장 출발 {leave}, " if leave else "") + f"항공편 출발 {dep} ({where})"
    elif t == "flight_change":
        changes = (extra or {}).get("changes") or {}
        lines = [f"{k}: {v}" for k, v in changes.items()]
        title = f"⚠️ {fn} 항공편 정보가 바뀌었어요"
        body = "\n".join(lines) or f"출발 {dep} ({where}) — 최신 정보를 확인해 주세요."
    elif t == "seat_reminder":
        title = f"💺 {fn} 추천 좌석을 다시 확인해 보세요"
        body = f"출발 {dep}. 체크인 때 추천 좌석이 남아 있는지 확인해 보세요."
    else:
        title, body = f"{fn} 알림", f"출발 {dep}"
    return {"title": title, "body": body, "link": notification_link(setting)}
