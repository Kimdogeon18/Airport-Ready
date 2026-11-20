import asyncio
import logging
from datetime import datetime, time, timedelta, timezone

from sqlalchemy import select

from app.auth.service import utcnow
from app.database import SessionLocal
from app.external.common import ExternalApiError
from app.flights import find_flights
from app.models import NotificationSetting, Trip
from app.time_utils import KOREA_TIME, utc_for_database

from .dispatcher import notify_flight_change, run_due

logger = logging.getLogger(__name__)


def check_flight_changes():
    now = utcnow()
    with SessionLocal() as db:
        trips = db.scalars(select(Trip).where(
            Trip.departure_at.between(now - timedelta(hours=2), now + timedelta(hours=24)),
            Trip.notifications.any(
                (NotificationSetting.notification_type == "flight_change")
                & (NotificationSetting.setting_status == "active")
                & NotificationSetting.receive_consent.is_(True)
            ),
        )).all()
        flights = {}
        for trip in trips:
            key = (trip.flight_number, trip.flight_date)
            if key not in flights:
                try:
                    flights[key] = find_flights(*key)
                except ExternalApiError:
                    flights[key] = []
            candidates = [flight for flight in flights[key] if flight["source"] != "schedule"
                          and flight["departure_airport"] == trip.departure_airport_code
                          and flight["arrival_airport"] == trip.arrival_airport_code]
            if len(candidates) != 1:
                continue
            flight = candidates[0]
            changes = {}
            for field, label in (("gate", "탑승구"), ("terminal", "터미널")):
                old, new = getattr(trip, field), flight.get(field)
                if new and old != new:
                    changes[label] = f"{old or '미배정'} → {new}"
                    setattr(trip, field, new)
            status = flight.get("status") or ""
            if any(word in status for word in ("결항", "지연", "취소")) and trip.flight_status != status:
                changes["운항 상태"] = status
                trip.flight_status = status
            estimate = flight.get("estimated_departure")
            if estimate:
                old = trip.departure_at.replace(tzinfo=timezone.utc).astimezone(KOREA_TIME)
                new = datetime.combine(old.date(), time.fromisoformat(estimate), KOREA_TIME)
                if new - old > timedelta(hours=12):
                    new -= timedelta(days=1)
                elif old - new > timedelta(hours=12):
                    new += timedelta(days=1)
                if new != old:
                    changes["출발 시각"] = f"{old:%m/%d %H:%M} → {new:%m/%d %H:%M}"
                    trip.departure_at = utc_for_database(new)
            if changes:
                notify_flight_change(db, trip, changes)
                db.commit()


async def notification_loop(action, interval):
    while True:
        try:
            await asyncio.to_thread(action)
        except Exception as error:
            logger.warning("Notification task %s failed: %s", action.__name__, type(error).__name__)
        await asyncio.sleep(interval)


def send_due():
    with SessionLocal() as db:
        run_due(db)
