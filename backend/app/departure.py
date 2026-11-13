from datetime import date, datetime, time, timedelta
from math import ceil
from typing import Literal

from pydantic import BaseModel, Field

from .external.common import ExternalApiError
from .external.kakao import car_route, transit_route
from .flights import KOREA_TIME
from .security import security_status


# Road-access points near the passenger terminals, in longitude/latitude order.
TERMINALS = {
    "ICN": {"T1": (126.4524, 37.4491), "T2": (126.4348, 37.4688)},
    "GMP": {"domestic": (126.8029, 37.5587), "international": (126.8037, 37.5661)},
    "PUS": {"domestic": (128.9488, 35.1709), "international": (128.9474, 35.1731)},
    "CJU": {"main": (126.4928, 33.5066)},
    "TAE": {"main": (128.6373, 35.8997)},
    "CJJ": {"main": (127.4934, 36.7224)},
}

TASK_MINUTES = {"meal": 45, "shopping": 20, "exchange": 15, "lounge": 30}
POST_SECURITY_TASKS = {"shopping", "lounge"}
LIVE_MAX_AGE = timedelta(minutes=10)


class Coordinates(BaseModel):
    longitude: float = Field(ge=-180, le=180)
    latitude: float = Field(ge=-90, le=90)


class DepartureRequest(BaseModel):
    departure_date: date
    scheduled_departure: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    airport: str = Field(pattern=r"^[A-Z]{3}$")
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


def live_security(plan: DepartureRequest, now: datetime) -> dict:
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
    if plan.travel_minutes is not None:
        travel = plan.travel_minutes
        source = "manual"
    else:
        if plan.origin is None:
            raise ValueError("출발지를 선택하거나 이동 시간을 입력하세요.")
        locations = TERMINALS.get(plan.airport, {})
        destination = locations.get("main") or locations.get(plan.terminal or plan.flight_type)
        if destination is None:
            raise ValueError("출발 터미널을 확인할 수 없어요. 이동 시간을 직접 입력하세요.")
        origin = (plan.origin.longitude, plan.origin.latitude)
        if plan.transport == "transit":
            try:
                route = transit_route(origin, destination)
            except ExternalApiError:
                raise ValueError("카카오맵에서 대중교통 경로를 가져오지 못했어요. 이동 시간을 직접 입력할 수 있어요.") from None
            source = "kakao_transit"
        else:
            route = car_route(origin, destination)
            distance = route["distance_km"]
            source = "kakao"
        travel = route["duration_min"]

    domestic = plan.flight_type == "domestic"
    before_security, after_security = (30, 60) if domestic else (60, 120)
    check_in = 0 if plan.online_check_in else 15
    baggage = 15 if plan.checked_bag else 0
    early_tasks = sum(TASK_MINUTES[task] for task in plan.tasks - POST_SECURITY_TASKS)
    late_tasks = sum(TASK_MINUTES[task] for task in plan.tasks & POST_SECURITY_TASKS)
    security = live_security(plan, datetime.now(KOREA_TIME))
    security_minutes = security.get("minutes", 0)
    security_at = flight_at - timedelta(minutes=after_security + security_minutes + late_tasks)
    arrival_at = security_at - timedelta(minutes=before_security + check_in + baggage + early_tasks + plan.extra_minutes)
    leave_at = arrival_at - timedelta(minutes=travel)
    return {
        "leave_at": leave_at,
        "arrive_at": arrival_at,
        "security_at": security_at,
        "security": security,
        "smart_pass": plan.airport == "ICN" and plan.smart_pass,
        "leave_time_passed": leave_at <= datetime.now(KOREA_TIME),
        "source": source,
        "distance_km": distance,
        "minutes": {
            "travel": travel,
            "airport": before_security + after_security,
            "check_in": check_in,
            "baggage": baggage,
            "tasks": early_tasks + late_tasks,
            "extra": plan.extra_minutes,
        },
    }
