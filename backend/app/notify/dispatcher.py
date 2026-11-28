"""
보낼 때가 된 알림을 찾아서 보내고 결과를 notification_deliveries 에 남긴다 (UC-05).

중복 방지: (notification_id, event_key) 가 유일하다. 보내기 전에 'pending' 행을 먼저 커밋해서,
작업이 두 개 동시에 돌아도 같은 알림은 한 번만 나간다.
너무 늦은 알림: 예정 시각보다 GRACE 이상 지나면 보내지 않고 'expired' 로 바꾼다 (서버가 잠들었다 깬 경우 등).
"""
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth.service import utcnow
from app.models import NotificationDelivery, NotificationSetting

from . import messages
from .senders import SendError, send_to_user

GRACE = timedelta(hours=2)


def _send(db: Session, setting: NotificationSetting, event_key: str, extra: dict | None = None) -> NotificationDelivery | None:
    content = messages.build(setting, extra)
    delivery = NotificationDelivery(notification_id=setting.notification_id, event_key=event_key,
                                    message_content=content, delivery_status="pending")
    db.add(delivery)
    try:
        db.commit()
    except IntegrityError:  # 이미 보냈거나 다른 작업이 보내는 중
        db.rollback()
        return None
    user = setting.trip.user
    try:
        if setting.delivery_method == "in_app":
            result = "앱에서 확인 가능"
        else:
            _, result = send_to_user(db, user, content["title"], content["body"], content["link"])
        delivery.record_result({"delivery_status": "sent", "result_message": result})
    except SendError as e:
        delivery.record_result({"delivery_status": "failed", "result_message": str(e)})
    except Exception as e:  # 알 수 없는 오류는 '결과 미확인'으로 남긴다
        delivery.record_result({"delivery_status": "unknown", "result_message": type(e).__name__})
    db.commit()
    return delivery


def run_due(db: Session, now=None) -> dict:
    """예정 시각이 된 활성 알림을 보낸다. 결과 개수를 돌려준다."""
    now = now or utcnow()
    due = db.scalars(select(NotificationSetting).where(
        NotificationSetting.setting_status == "active",
        NotificationSetting.receive_consent.is_(True),
        NotificationSetting.scheduled_at.is_not(None),
        NotificationSetting.scheduled_at <= now,
    )).all()
    stats = {"sent": 0, "failed": 0, "skipped": 0, "expired": 0}
    for s in due:
        if now - s.scheduled_at > GRACE:
            s.setting_status = "expired"
            db.commit()
            stats["expired"] += 1
            continue
        d = _send(db, s, f"{s.notification_type}:{s.scheduled_at:%Y%m%d%H%M}")
        if d is None:
            stats["skipped"] += 1
        else:
            stats["sent" if d.delivery_status == "sent" else "failed"] += 1
        # 시각을 정해 한 번 보내는 알림은 보낸 뒤 만료
        s.setting_status = "expired"
        db.commit()
    return stats


def notify_flight_change(db: Session, trip, changes: dict) -> int:
    """항공편 조회 기능에서 게이트·시각 등이 바뀐 걸 발견하면 부른다 (RF-406).

    changes 예: {"게이트": "23 → 41", "출발": "10:30 → 11:10"}. flight_change 알림을 신청한 경우에만 보낸다.
    """
    key = "change:" + "|".join(f"{k}={v}" for k, v in sorted(changes.items()))[:56]
    sent = 0
    for s in trip.notifications:
        if s.notification_type == "flight_change" and s.setting_status == "active" and s.receive_consent:
            d = _send(db, s, key, {"changes": changes})
            sent += 1 if d and d.delivery_status == "sent" else 0
    return sent
