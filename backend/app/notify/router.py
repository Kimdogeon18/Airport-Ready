"""
알림 신청·관리 API (UC-04). 로그인한 사용자의 여행(trips)에만 접근할 수 있다.

| 메서드 | 주소 | 하는 일 |
|---|---|---|
| GET    | /api/notifications?trip_id= | 내 알림 목록 |
| POST   | /api/notifications | 알림 신청 {trip_id, notification_type, lead_minutes?, scheduled_at?, receive_consent} |
| PATCH  | /api/notifications/{id} | 시각·미리 알림 분 변경 |
| DELETE | /api/notifications/{id} | 알림 해제 (발송 대상에서 빠짐) |
| POST   | /api/notifications/test | 지금 나에게 테스트 알림 보내기 (Gmail 또는 카카오톡) |

notification_type: checkin(온라인 체크인 시작) · departure(권장 출발시각) · flight_change(항공편 변경 시) · seat_reminder(출발 24시간 전)
시각 계산: 기준 시각 - lead_minutes. 기준은 checkin=체크인 시작, departure=travel_plans.recommended_leave_at,
seat_reminder=출발 24시간 전. scheduled_at 을 직접 주면 그 시각(UTC).
"""
from datetime import date, datetime, time, timedelta, timezone
from threading import Lock
from time import monotonic
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, contains_eager

from app.auth import current_user
from app.auth.service import utcnow
from app.database import get_db
from app.flights import flight_key
from app.time_utils import KOREA_TIME, utc_for_database
from app.models import NotificationDelivery, NotificationSetting, Trip, User
from app.trips import ensure_trip_airports, find_saved_flight, lock_trip_changes, trip_snapshot

from . import messages
from .senders import SendError, channel_for, send_to_user

router = APIRouter(prefix="/api/notifications", tags=["notifications"])
TEST_SEND_WINDOW = 60
TEST_SEND_LIMIT = 30
_test_send_lock = Lock()


class NotificationIn(BaseModel):
    trip_id: int
    notification_type: str
    lead_minutes: int | None = None
    scheduled_at: datetime | None = None
    receive_consent: bool = False


class NotificationPatch(BaseModel):
    lead_minutes: int | None = None
    scheduled_at: datetime | None = None


class FlightNotificationIn(BaseModel):
    flight_number: str = Field(max_length=16)
    flight_date: date
    departure_airport: str = Field(pattern=r"^[A-Z]{3}$")
    arrival_airport: str | None = Field(default=None, pattern=r"^[A-Z]{3}$")
    scheduled_departure: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    terminal: str | None = Field(default=None, max_length=20)
    gate: str | None = Field(default=None, max_length=10)
    notification_type: Literal["checkin", "departure", "seat_reminder", "flight_change"]
    recommended_leave_at: datetime | None = None
    receive_consent: bool = False


class NotificationOut(BaseModel):
    notification_id: int
    trip_id: int
    notification_type: str
    scheduled_at: datetime | None
    lead_minutes: int | None
    delivery_method: str
    setting_status: str
    flight_number: str
    flight_date: date


def _out(setting: NotificationSetting) -> NotificationOut:
    return NotificationOut(
        notification_id=setting.notification_id,
        trip_id=setting.trip_id,
        notification_type=setting.notification_type,
        scheduled_at=setting.scheduled_at.replace(tzinfo=timezone.utc) if setting.scheduled_at else None,
        lead_minutes=setting.lead_minutes,
        delivery_method=setting.delivery_method,
        setting_status=setting.setting_status,
        flight_number=setting.trip.flight_number,
        flight_date=setting.trip.flight_date,
    )


def _my_trip(db: Session, user: User, trip_id: int) -> Trip:
    trip = db.get(Trip, trip_id)
    if trip is None or trip.user_id != user.user_id:  # 다른 사람 여행은 없는 것처럼 답한다
        raise HTTPException(404, "여행 정보를 찾을 수 없어요")
    return trip


def _my_setting(db: Session, user: User, nid: int) -> NotificationSetting:
    s = db.get(NotificationSetting, nid)
    if s is None or s.trip.user_id != user.user_id:
        raise HTTPException(404, "알림을 찾을 수 없어요")
    return s


def compute_time(trip: Trip, ntype: str, lead: int | None, given: datetime | None) -> datetime | None:
    if given is not None:  # 시간대가 없으면 UTC 로 본다. 있으면 UTC 로 바꿔 저장 (DB 규칙)
        return utc_for_database(given)
    lead_td = timedelta(minutes=lead or 0)
    if ntype == "checkin":
        base = messages.checkin_open_at(trip)
    elif ntype == "departure":
        base = trip.travel_plan.recommended_leave_at if trip.travel_plan else None
    elif ntype == "seat_reminder":
        base = trip.departure_at - timedelta(hours=24) if trip.departure_at else None
    else:  # flight_change 는 바뀔 때 보낸다
        return None
    return base - lead_td if base else None


@router.get("", response_model=list[NotificationOut])
def list_mine(trip_id: int | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    query = (
        select(NotificationSetting)
        .join(NotificationSetting.trip)
        .options(contains_eager(NotificationSetting.trip))
        .where(Trip.user_id == user.user_id)
    )
    if trip_id is not None:
        query = query.where(NotificationSetting.trip_id == trip_id)
    return [_out(setting) for setting in db.scalars(query.order_by(NotificationSetting.scheduled_at))]


@router.post("", response_model=NotificationOut, status_code=201)
def create(body: NotificationIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    trip = _my_trip(db, user, body.trip_id)
    return save_setting(db, user, trip, body)


def save_setting(db: Session, user: User, trip: Trip, body: NotificationIn):
    if body.notification_type not in messages.TYPES:
        raise HTTPException(422, f"notification_type 은 {', '.join(messages.TYPES)} 중 하나")
    if not body.receive_consent:
        raise HTTPException(422, "알림 수신 동의가 필요해요")
    channel = channel_for(user) or "in_app"
    when = compute_time(trip, body.notification_type, body.lead_minutes, body.scheduled_at)
    if body.notification_type != "flight_change":
        if when is None:
            raise HTTPException(409, "알림 시각을 정할 정보가 없어요 (출발시각 또는 권장 출발시각 계산 필요)")
        if when <= utcnow():
            raise HTTPException(409, "알림 시각이 이미 지났어요")
    existing = next((s for s in trip.notifications if s.notification_type == body.notification_type
                     and s.scheduled_at == when and s.delivery_method == channel
                     and s.setting_status == "active"), None)
    if existing:
        db.commit()
        return _out(existing)
    for previous in trip.notifications:
        if previous.notification_type == body.notification_type and previous.setting_status == "active":
            previous.disable()
    s = NotificationSetting(trip=trip, notification_type=body.notification_type, scheduled_at=when,
                            lead_minutes=body.lead_minutes, delivery_method=channel,
                            recipient_reference=user.email if channel == "email" else f"{channel}:{user.user_id}",
                            receive_consent=True, setting_status="active")
    db.add(s)
    db.commit()
    return _out(s)


@router.post("/flight", response_model=NotificationOut, status_code=201)
def create_for_flight(body: FlightNotificationIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    number = flight_key(body.flight_number)
    if not number:
        raise HTTPException(422, "올바른 항공편명을 입력하세요.")
    departure = datetime.combine(body.flight_date, time.fromisoformat(body.scheduled_departure), KOREA_TIME)
    departure = utc_for_database(departure)
    if departure <= utcnow():
        raise HTTPException(409, "이미 출발 예정 시각이 지난 항공편이에요.")
    if body.notification_type == "departure" and (
        body.recommended_leave_at is None or body.recommended_leave_at.tzinfo is None
        or utc_for_database(body.recommended_leave_at) > departure
    ):
        raise HTTPException(422, "출발시간 안내에서 권장 출발시간을 먼저 계산하세요.")

    # Serialize reservations so repeated clicks cannot create duplicate trips or schedules.
    lock_trip_changes(db, user.user_id)

    ensure_trip_airports(db, body.departure_airport, body.arrival_airport)
    trip = find_saved_flight(db, user.user_id, number, body.flight_date, body.departure_airport, body.arrival_airport)
    if trip is None:
        trip = Trip(user_id=user.user_id, flight_number=number, flight_date=body.flight_date,
                    airline_code=number[:2])
        db.add(trip)
    trip.update_flight({
        "departure_at": departure, "departure_airport_code": body.departure_airport,
        "arrival_airport_code": body.arrival_airport,
        "terminal": body.terminal or trip.terminal, "gate": body.gate or trip.gate,
    })
    db.flush()
    return save_setting(db, user, trip, NotificationIn(
        trip_id=trip.trip_id, notification_type=body.notification_type,
        scheduled_at=body.recommended_leave_at if body.notification_type == "departure" else None,
        receive_consent=body.receive_consent,
    ))


@router.get("/inbox")
def inbox(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return [
        {"id": item["delivery_id"], "title": item["title"], "body": item["body"],
         "status": item["status"], "channel": item["delivery_method"],
         "notification_id": item["notification_id"]}
        for item in _deliveries(db, user.user_id, 50)
    ]


@router.get("/deliveries")
def my_deliveries(limit: int = 50, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return _deliveries(db, user.user_id, max(1, min(limit, 200)))


def _deliveries(db: Session, user_id: int, limit: int):
    query = (
        select(NotificationDelivery, NotificationSetting, Trip)
        .join(NotificationDelivery.setting)
        .join(NotificationSetting.trip)
        .where(Trip.user_id == user_id)
        .order_by(NotificationDelivery.delivery_id.desc())
        .limit(limit)
    )
    return [
        {
            "delivery_id": delivery.delivery_id,
            "notification_id": setting.notification_id,
            "trip_id": trip.trip_id,
            "flight_number": trip.flight_number,
            "notification_type": setting.notification_type,
            "delivery_method": setting.delivery_method,
            "title": (delivery.message_content or {}).get("title"),
            "body": (delivery.message_content or {}).get("body"),
            "status": delivery.delivery_status,
            "sent_at": delivery.created_at.isoformat() + "Z" if delivery.created_at else None,
        }
        for delivery, setting, trip in db.execute(query)
    ]


@router.get("/{nid}/context")
def open_notification(nid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    setting = _my_setting(db, user, nid)
    delivery = db.scalar(select(NotificationDelivery)
                         .where(NotificationDelivery.notification_id == nid)
                         .order_by(NotificationDelivery.delivery_id.desc()).limit(1))
    content = delivery.message_content if delivery and delivery.message_content else messages.build(setting)
    return {
        "notification_id": nid,
        "notification_type": setting.notification_type,
        "page": messages.DESTINATIONS.get(setting.notification_type, "result"),
        "title": content.get("title"), "body": content.get("body"),
        "trip": trip_snapshot(setting.trip),
    }


@router.patch("/{nid}", response_model=NotificationOut)
def update(nid: int, body: NotificationPatch, user: User = Depends(current_user), db: Session = Depends(get_db)):
    s = _my_setting(db, user, nid)
    when = compute_time(s.trip, s.notification_type, body.lead_minutes, body.scheduled_at)
    if s.notification_type != "flight_change" and (when is None or when <= utcnow()):
        raise HTTPException(409, "알림 시각이 없거나 이미 지났어요")
    s.update_settings({"lead_minutes": body.lead_minutes, "scheduled_at": when, "setting_status": "active"})
    db.commit()
    return _out(s)


@router.delete("/{nid}", status_code=204)
def disable(nid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    s = _my_setting(db, user, nid)
    s.disable()
    db.commit()


@router.post("/test")
def send_test(request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)):
    with _test_send_lock:
        now = monotonic()
        recent = {
            user_id: sent_at
            for user_id, sent_at in getattr(request.app.state, "test_send_times", {}).items()
            if now - sent_at < TEST_SEND_WINDOW
        }
        if user.user_id in recent or len(recent) >= TEST_SEND_LIMIT:
            raise HTTPException(429, "1분 후 테스트 알림을 다시 보내 주세요.",
                                headers={"Retry-After": str(TEST_SEND_WINDOW)})
        recent[user.user_id] = now
        request.app.state.test_send_times = recent

    try:
        method, result = send_to_user(db, user, "✈️ Airport Ready 테스트 알림",
                                      "알림이 잘 도착했어요. 출발·체크인 알림도 이렇게 받아요.")
    except SendError as e:
        raise HTTPException(502, str(e)) from None
    return {"delivery_method": method, "result": result}
