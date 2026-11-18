"""
내 항공편 저장 (trips) — 담당: 이윤성. 항공편 조회 결과를 로그인한 사용자 계정에 저장해서 알림·좌석 추천에 쓴다.

| 메서드 | 주소 | 하는 일 |
|---|---|---|
| POST   | /api/trips | 조회한 항공편 저장 (같은 사람·편명·출발일이면 최신 정보로 갱신) |
| GET    | /api/trips | 내 항공편 목록 (출발 시각 순) |
| DELETE | /api/trips/{trip_id} | 삭제 (걸려 있던 알림도 같이 삭제) |
| GET    | /api/trips/{trip_id}/layouts | 이 항공편의 좌석 배치 후보 (확정 여부·후보 목록·모든 후보에 있는 좌석) |
| PUT    | /api/trips/{trip_id}/layout | 후보 중 하나로 좌석 배치 정하기 {layout_id} |

좌석 배치: 등록번호·기종으로 app/layouts.py 가 정한다. 하나로 정해지면 layout_id 에 넣고,
후보가 여러 개면 비워 두었다가 사용자가 고르면(PUT) 넣는다.

시각: 조회 결과의 출발 시각은 출발 공항 현지 시각(HH:MM)이라, 출발 공항 시간대(airports.timezone, 없으면 한국)로 UTC 로 바꿔 저장한다.
"""
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import current_user
from app.database import get_db
from app.layouts import candidate_layouts, common_seats
from app.models import Airport, Trip, User

router = APIRouter(prefix="/api/trips", tags=["trips"])


class TripIn(BaseModel):
    flight_number: str = Field(max_length=10)
    departure_date: date
    scheduled_departure: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")  # 출발 공항 현지 시각
    departure_airport: str | None = Field(default=None, max_length=3)
    arrival_airport: str | None = Field(default=None, max_length=3)
    terminal: str | None = Field(default=None, max_length=20)
    gate: str | None = Field(default=None, max_length=10)
    aircraft_type: str | None = Field(default=None, max_length=20)
    aircraft_registration: str | None = Field(default=None, max_length=10)
    status: str | None = Field(default=None, max_length=20)


def _known_airport(db: Session, code: str | None) -> str | None:
    """airports 에 있는 공항만 외래키로 저장한다 (없는 공항이면 NULL)."""
    code = (code or "").upper() or None
    return code if code and db.get(Airport, code) else None


KST = timezone(timedelta(hours=9))


def _tz(name: str | None):
    """시간대 이름 → tzinfo. Windows 에 시간대 DB(tzdata)가 없으면 한국 시간(+9)으로 본다."""
    try:
        return ZoneInfo(name or "Asia/Seoul")
    except (ZoneInfoNotFoundError, ValueError):
        return KST


def _to_utc(db: Session, day: date, hhmm: str | None, airport: str | None) -> datetime | None:
    if not hhmm:
        return None
    a = db.get(Airport, airport) if airport else None
    tz = _tz(a.timezone if a else None)
    local = datetime.combine(day, time(int(hhmm[:2]), int(hhmm[3:])), tzinfo=tz)
    return local.astimezone(timezone.utc).replace(tzinfo=None)


def _out(t: Trip) -> dict:
    return {
        "trip_id": t.trip_id, "flight_number": t.flight_number, "flight_date": t.flight_date.isoformat(),
        "departure_at": t.departure_at.isoformat() + "Z" if t.departure_at else None,
        "departure_airport": t.departure_airport_code, "arrival_airport": t.arrival_airport_code,
        "airline_code": t.airline_code, "terminal": t.terminal, "gate": t.gate,
        "aircraft_type": t.aircraft_type, "aircraft_registration": t.aircraft_registration,
        "layout_id": t.layout_id, "flight_status": t.flight_status,
        "active_notifications": sum(1 for n in t.notifications if n.setting_status == "active"),
    }


@router.post("", status_code=201)
def save_trip(body: TripIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    number = body.flight_number.replace(" ", "").upper()
    dep = (body.departure_airport or "").upper() or None
    trip = db.scalar(select(Trip).where(Trip.user_id == user.user_id, Trip.flight_number == number,
                                        Trip.flight_date == body.departure_date))
    if trip is None:
        trip = Trip(user_id=user.user_id, flight_number=number, flight_date=body.departure_date)
        db.add(trip)
    trip.update_flight({
        "departure_at": _to_utc(db, body.departure_date, body.scheduled_departure, dep),
        "departure_airport_code": _known_airport(db, dep),
        "arrival_airport_code": _known_airport(db, body.arrival_airport),
        "airline_code": number[:2],
        "aircraft_type": body.aircraft_type, "terminal": body.terminal, "gate": body.gate,
        "flight_status": body.status,
        "aircraft_registration": (body.aircraft_registration or "").replace("-", "").strip().upper() or None,
    })
    found = candidate_layouts(db, trip.airline_code, trip.aircraft_type, trip.aircraft_registration)
    if found["confirmed"]:
        trip.layout_id = found["layout_id"]
    elif trip.layout_id not in {c["layout_id"] for c in found["candidates"]}:
        trip.layout_id = None  # 기종이 바뀌었으면 예전에 고른 배치는 버린다
    db.commit()
    out = _out(trip)
    out["layout"] = found
    return out


@router.get("")
def my_trips(user: User = Depends(current_user), db: Session = Depends(get_db)):
    trips = db.scalars(select(Trip).where(Trip.user_id == user.user_id)
                       .order_by(Trip.departure_at.is_(None), Trip.departure_at, Trip.trip_id)).all()
    return [_out(t) for t in trips]


def _my_trip(db: Session, user: User, trip_id: int) -> Trip:
    trip = db.get(Trip, trip_id)
    if trip is None or trip.user_id != user.user_id:  # 다른 사람 여행은 없는 것처럼 답한다
        raise HTTPException(404, "여행 정보를 찾을 수 없어요")
    return trip


class LayoutChoice(BaseModel):
    layout_id: int


@router.get("/{trip_id}/layouts")
def trip_layouts(trip_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    trip = _my_trip(db, user, trip_id)
    found = candidate_layouts(db, trip.airline_code, trip.aircraft_type, trip.aircraft_registration)
    ids = [c["layout_id"] for c in found["candidates"]]
    return {**found, "selected_layout_id": trip.layout_id,
            "common_seats": common_seats(db, ids) if len(ids) > 1 else None}


@router.put("/{trip_id}/layout")
def choose_layout(trip_id: int, body: LayoutChoice, user: User = Depends(current_user), db: Session = Depends(get_db)):
    trip = _my_trip(db, user, trip_id)
    found = candidate_layouts(db, trip.airline_code, trip.aircraft_type, trip.aircraft_registration)
    if body.layout_id not in {c["layout_id"] for c in found["candidates"]}:
        raise HTTPException(409, "이 항공편 기종의 좌석 배치 후보가 아니에요")
    trip.layout_id = body.layout_id
    db.commit()
    return _out(trip)


@router.delete("/{trip_id}", status_code=204)
def delete_trip(trip_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    trip = _my_trip(db, user, trip_id)
    db.delete(trip)
    db.commit()
