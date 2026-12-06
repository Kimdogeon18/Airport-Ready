from datetime import date, datetime, time, timedelta
from math import ceil
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from .external.common import ExternalApiError
from .external.iiac import TERMINAL as INCHEON_TERMINAL_IDS
from .external.kakao import car_route, transit_route
from .flights import flight_key
from .security import security_status
from .time_utils import KOREA_TIME


# Road-access points near the passenger terminals, in longitude/latitude order.
TERMINALS = {
    "ICN": {"T1": (126.4524, 37.4491), "T2": (126.4348, 37.4688)},
    "GMP": {"domestic": (126.8029, 37.5587), "international": (126.8037, 37.5661)},
    "PUS": {"domestic": (128.9488, 35.1709), "international": (128.9474, 35.1731)},
    "CJU": {"main": (126.4928, 33.5066)},
    "TAE": {"main": (128.6373, 35.8997)},
    "CJJ": {"main": (127.4934, 36.7224)},
}

POST_SECURITY_TASK_MINUTES = {"meal": 45, "shopping": 20, "lounge": 30}
EXCHANGE_MINUTES = 15
CHECK_IN_CUTOFF_MINUTES = {
    "KE": {"domestic": 30, "international": 60},
    "TW": {"domestic": 30, "international": 50},
    "YP": {"international": 60},
}
TRINITY_INCHEON_COUNTER = "https://www.trinityairways.com/app/serviceInfo/airportCounter?airportCode=ICN"
TRINITY_GIMPO_COUNTER = "https://www.trinityairways.com/app/serviceInfo/airportCounter?airportCode=GMP"
AIR_PREMIA_COUNTER = "https://www.airpremia.com/kr/ko/support/checkin/info"
COUNTER_WINDOWS = {
    ("TW", "ICN", "international"): (180, 50, TRINITY_INCHEON_COUNTER),
    ("TW", "GMP", "domestic"): (90, 30, TRINITY_GIMPO_COUNTER),
    ("TW", "GMP", "international"): (150, 50, TRINITY_GIMPO_COUNTER),
    ("YP", "ICN", "international"): (180, 60, AIR_PREMIA_COUNTER),
}
# Trinity publishes a four-hour opening for its Incheon routes to Europe, Vancouver, Sydney and Tashkent.
TRINITY_ICN_EARLY_OPENING = {"BCN", "CDG", "FCO", "FRA", "ZAG", "YVR", "SYD", "TAS"}
FALLBACK_CUTOFF_MINUTES = 60
FALLBACK_ARRIVAL_BEFORE_CUTOFF = 60
MINIMUM_SECURITY_MINUTES = 15
INCHEON_SCREENING_MINUTES = 5
# Planning allowances for reaching the gate, including terminal walking and international passport control.
AFTER_SECURITY_TRANSIT_MINUTES = {"domestic": 15, "international": 20}
GATE_READY_BEFORE_DEPARTURE = {"domestic": 20, "international": 40}
LIVE_MAX_AGE = timedelta(minutes=10)
# T2 SmartPass-only entrances; general passengers must use other checkpoints.
# https://www.korea.kr/news/policyNewsView.do?newsId=148965594
T2_SMART_PASS_ONLY = {"DG1_D", "DG2_C", "DG2_D"}


class Coordinates(BaseModel):
    longitude: float = Field(ge=-180, le=180)
    latitude: float = Field(ge=-90, le=90)


class DepartureRequest(BaseModel):
    departure_date: date
    scheduled_departure: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    flight_number: str = Field(default="", max_length=16)
    operating_flight: str = Field(default="", max_length=16)
    airport: str = Field(pattern=r"^[A-Z]{3}$")
    arrival_airport: str | None = Field(default=None, pattern=r"^[A-Z]{3}$")
    terminal: Literal["T1", "T2"] | None = None
    flight_type: Literal["domestic", "international"] | None = None
    transport: Literal["car", "taxi", "transit"]
    origin: Coordinates | None = None
    travel_minutes: int | None = Field(default=None, ge=1, le=1440)
    checked_bag: bool = False
    online_check_in: bool = False
    smart_pass: bool = False
    tasks: set[Literal["meal", "shopping", "exchange", "lounge"]] = Field(default_factory=set)
    extra_minutes: int = Field(default=0, ge=0, le=360)

    @field_validator("terminal", mode="before")
    @classmethod
    def normalize_terminal(cls, value):
        if not isinstance(value, str):
            return value
        code = value.strip().upper()
        terminal = INCHEON_TERMINAL_IDS.get(code, code)
        # For departures, passengers reach the concourse after clearing Terminal 1.
        return "T1" if terminal == "탑승동" else terminal or None


def live_security(plan: DepartureRequest, now: datetime) -> dict:
    if plan.airport == "ICN" and plan.terminal is None:
        return {"status": "unavailable", "reason": "terminal_unknown"}
    try:
        status = security_status(plan.airport, plan.terminal, plan.flight_type)
    except ExternalApiError:
        return {"status": "unavailable"}

    if status["status"] != "ok":
        return {"status": status["status"]}
    if status["source"] == "incheon":
        open_checkpoints = [
            checkpoint for checkpoint in status["checkpoints"]
            if checkpoint["wait_minutes"] is not None
            and (plan.terminal != "T2" or plan.smart_pass or checkpoint["id"] not in T2_SMART_PASS_ONLY)
            and checkpoint["observed_timestamp"]
            and timedelta(0) <= now - datetime.fromisoformat(checkpoint["observed_timestamp"]) <= LIVE_MAX_AGE
        ]
        if open_checkpoints:
            checkpoint = min(open_checkpoints, key=lambda item: item["wait_minutes"])
            return {
                "status": "ok", "source": "incheon", "minutes": checkpoint["wait_minutes"],
                "checkpoint": checkpoint["label"], "observed_at": checkpoint["observed_timestamp"],
            }
    else:
        observed = status["duration_observed_at"]
        if observed:
            timestamp = datetime.combine(now.date(), time.fromisoformat(observed), KOREA_TIME)
            if timestamp > now:
                timestamp -= timedelta(days=1)
            stage = next(stage for stage in status["stages"] if stage["id"] == "security")
            if now - timestamp <= LIVE_MAX_AGE and stage["duration_seconds"] is not None:
                return {
                    "status": "ok", "source": "kac", "minutes": ceil(stage["duration_seconds"] / 60),
                    "observed_at": timestamp.isoformat(),
                }
    return {"status": "unavailable"}


def calculate_departure(plan: DepartureRequest) -> dict:
    flight_at = datetime.combine(
        plan.departure_date, time.fromisoformat(plan.scheduled_departure), KOREA_TIME
    )
    now = datetime.now(KOREA_TIME)
    if flight_at <= now:
        raise ValueError("이미 출발 예정 시각이 지난 항공편이에요.")

    distance = None
    transit = None
    if plan.travel_minutes is not None:
        travel = plan.travel_minutes
        source = "manual"
    else:
        if plan.origin is None:
            raise ValueError("출발지를 선택하거나 이동 시간을 입력하세요.")
        locations = TERMINALS.get(plan.airport, {})
        destination = locations.get("main") or locations.get(plan.terminal or plan.flight_type)
        if destination is None:
            if plan.airport == "ICN":
                raise ValueError("항공권에 표시된 인천공항 출발 터미널을 선택하세요.")
            raise ValueError("출발 터미널을 확인할 수 없어요. 이동 시간을 직접 입력하세요.")
        origin = (plan.origin.longitude, plan.origin.latitude)
        if plan.transport == "transit":
            try:
                route = transit_route(origin, destination)
            except ExternalApiError:
                raise ValueError("카카오맵에서 대중교통 경로를 가져오지 못했어요. 이동 시간을 직접 입력할 수 있어요.") from None
            source = "kakao_transit"
            transit = route
        else:
            route = car_route(origin, destination)
            distance = route["distance_km"]
            source = "kakao"
        travel = route["duration_min"]

    check_in = 0 if plan.online_check_in else 15
    baggage = 15 if plan.checked_bag else 0
    pre_security_tasks = EXCHANGE_MINUTES if "exchange" in plan.tasks else 0
    post_security_tasks = sum(POST_SECURITY_TASK_MINUTES.get(task, 0) for task in plan.tasks)
    airline = (flight_key(plan.operating_flight) or flight_key(plan.flight_number))[:2]
    # The Incheon departure feed does not always include a route type.
    route_type = plan.flight_type or "international"
    opening, official_cutoff, counter_source = COUNTER_WINDOWS.get(
        (airline, plan.airport, route_type),
        (None, CHECK_IN_CUTOFF_MINUTES.get(airline, {}).get(route_type), None),
    )
    if airline == "TW" and plan.airport == "ICN" and route_type == "international":
        if plan.arrival_airport in TRINITY_ICN_EARLY_OPENING:
            opening = 240
    cutoff = official_cutoff if official_cutoff is not None else FALLBACK_CUTOFF_MINUTES
    airport_arrival = ceil((opening + cutoff) / 2) if opening is not None else cutoff + FALLBACK_ARRIVAL_BEFORE_CUTOFF
    calculated_at = datetime.now(KOREA_TIME)
    security = live_security(plan, calculated_at)
    counter_required = not plan.online_check_in or plan.checked_bag

    def arrival_schedule(screening_minutes):
        after_counter = (
            check_in + baggage + screening_minutes + AFTER_SECURITY_TRANSIT_MINUTES[route_type]
            + post_security_tasks + GATE_READY_BEFORE_DEPARTURE[route_type]
        )
        # Exchange can be completed before the airline counter opens.
        shortfall = max(0, after_counter - opening) if opening is not None and counter_required else 0
        adjustment = max(0, pre_security_tasks + after_counter - airport_arrival - shortfall)
        arrival = flight_at - timedelta(minutes=airport_arrival + adjustment + plan.extra_minutes)
        return arrival, adjustment, shortfall

    # Today's queue is a reference, not a forecast for a different arrival day.
    security_minutes = MINIMUM_SECURITY_MINUTES
    arrival_at, airport_time_adjustment, counter_opening_shortfall = arrival_schedule(security_minutes)
    use_observation = security.get("status") == "ok" and arrival_at.date() == calculated_at.date()
    if use_observation:
        security_minutes = max(MINIMUM_SECURITY_MINUTES, security.get("minutes", 0) + (
            INCHEON_SCREENING_MINUTES if security.get("source") == "incheon" else 0
        ))
        arrival_at, airport_time_adjustment, counter_opening_shortfall = arrival_schedule(security_minutes)
    security = {**security, "used_for_calculation": use_observation}
    leave_at = arrival_at - timedelta(minutes=travel)
    return {
        "leave_at": leave_at,
        "arrive_at": arrival_at,
        "destination_terminal": plan.terminal if plan.airport == "ICN" else None,
        "calculated_at": calculated_at,
        "has_airline_cutoff": official_cutoff is not None,
        "counter_window": {
            "opens_at": flight_at - timedelta(minutes=opening) if opening is not None else None,
            "closes_at": flight_at - timedelta(minutes=cutoff) if official_cutoff is not None else None,
            "source": counter_source,
        },
        "security": security,
        "smart_pass": plan.airport == "ICN" and plan.smart_pass,
        "leave_time_passed": leave_at <= calculated_at,
        "source": source,
        "distance_km": distance,
        "transit": transit,
        "minutes": {
            "travel": travel,
            "airport_arrival": airport_arrival,
            "check_in_cutoff": cutoff,
            "arrival_before_cutoff": airport_arrival - cutoff,
            "airport_time_adjustment": airport_time_adjustment,
            "counter_opening_shortfall": counter_opening_shortfall,
            "check_in": check_in,
            "baggage": baggage,
            "security_estimate": security_minutes,
            "airport_total": airport_arrival + airport_time_adjustment + plan.extra_minutes,
            "after_security_transit": AFTER_SECURITY_TRANSIT_MINUTES[route_type],
            "gate_ready_before_departure": GATE_READY_BEFORE_DEPARTURE[route_type],
            "tasks": pre_security_tasks + post_security_tasks,
            "pre_security_tasks": pre_security_tasks,
            "post_security_tasks": post_security_tasks,
            "extra": plan.extra_minutes,
        },
    }
