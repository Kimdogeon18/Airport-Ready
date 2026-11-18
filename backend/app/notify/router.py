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
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import current_user
from app.auth.service import utcnow
from app.database import get_db
from app.models import NotificationDelivery, NotificationSetting, Trip, User

from . import messages
from .senders import SendError, channel_for, send_to_user

router = APIRouter(prefix="/api/notifications", tags=["notifications"])


class NotificationIn(BaseModel):
    trip_id: int
    notification_type: str
    lead_minutes: int | None = None
    scheduled_at: datetime | None = None
    receive_consent: bool = False


class NotificationPatch(BaseModel):
    lead_minutes: int | None = None
    scheduled_at: datetime | None = None


class NotificationOut(BaseModel):
    notification_id: int
    trip_id: int
    notification_type: str
    scheduled_at: datetime | None
    lead_minutes: int | None
    delivery_method: str
    setting_status: str


def _out(s: NotificationSetting) -> NotificationOut:
    return NotificationOut(notification_id=s.notification_id, trip_id=s.trip_id, notification_type=s.notification_type,
                           scheduled_at=s.scheduled_at, lead_minutes=s.lead_minutes,
                           delivery_method=s.delivery_method, setting_status=s.setting_status)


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
        return given if given.tzinfo is None else given.astimezone(timezone.utc).replace(tzinfo=None)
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
    q = select(NotificationSetting).join(Trip).where(Trip.user_id == user.user_id)
    if trip_id is not None:
        q = q.where(NotificationSetting.trip_id == trip_id)
    return [_out(s) for s in db.scalars(q.order_by(NotificationSetting.scheduled_at))]


@router.post("", response_model=NotificationOut, status_code=201)
def create(body: NotificationIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if body.notification_type not in messages.TYPES:
        raise HTTPException(422, f"notification_type 은 {', '.join(messages.TYPES)} 중 하나")
    if not body.receive_consent:
        raise HTTPException(422, "알림 수신 동의가 필요해요")
    channel = channel_for(user)
    if channel is None:
        raise HTTPException(409, "알림을 받을 수단이 없어요. 카카오 로그인이면 '카카오톡 메시지 전송'에 동의해 주세요")
    trip = _my_trip(db, user, body.trip_id)
    when = compute_time(trip, body.notification_type, body.lead_minutes, body.scheduled_at)
    if body.notification_type != "flight_change":
        if when is None:
            raise HTTPException(409, "알림 시각을 정할 정보가 없어요 (출발시각 또는 권장 출발시각 계산 필요)")
        if when <= utcnow():
            raise HTTPException(409, "알림 시각이 이미 지났어요")
    s = NotificationSetting(trip_id=trip.trip_id, notification_type=body.notification_type, scheduled_at=when,
                            lead_minutes=body.lead_minutes, delivery_method=channel,
                            recipient_reference=user.email if channel == "email" else f"kakao:{user.user_id}",
                            receive_consent=True, setting_status="active")
    db.add(s)
    db.commit()
    return _out(s)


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


@router.get("/deliveries")
def my_deliveries(limit: int = 50, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """받은 알림 (보낸 기록). 최근 것부터."""
    q = (select(NotificationDelivery, NotificationSetting, Trip)
         .join(NotificationSetting, NotificationDelivery.notification_id == NotificationSetting.notification_id)
         .join(Trip, NotificationSetting.trip_id == Trip.trip_id)
         .where(Trip.user_id == user.user_id)
         .order_by(NotificationDelivery.delivery_id.desc()).limit(min(limit, 200)))
    return [{
        "delivery_id": d.delivery_id, "trip_id": t.trip_id, "flight_number": t.flight_number,
        "notification_type": s.notification_type, "delivery_method": s.delivery_method,
        "title": (d.message_content or {}).get("title"), "body": (d.message_content or {}).get("body"),
        "status": d.delivery_status, "sent_at": d.created_at.isoformat() + "Z" if d.created_at else None,
    } for d, s, t in db.execute(q)]


@router.post("/test")
def send_test(user: User = Depends(current_user), db: Session = Depends(get_db)):
    try:
        method, result = send_to_user(db, user, "✈️ Airport Ready 테스트 알림",
                                      "알림이 잘 도착했어요. 출발·체크인 알림도 이렇게 받아요.")
    except SendError as e:
        raise HTTPException(502, str(e)) from None
    return {"delivery_method": method, "result": result}
