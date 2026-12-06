from datetime import timedelta
from urllib.parse import parse_qs, urlsplit

import pytest
from sqlalchemy import select

from app.auth import service
from app.models import NotificationDelivery, NotificationSetting, Trip
from app.notify import messages


@pytest.fixture(autouse=True)
def https_client(client):
    # Exercise the production Secure-cookie behavior rather than disabling it.
    client.base_url = "https://testserver"


def notification(client, kind="departure", status="expired"):
    user = client.post("/api/auth/google", json={"credential": "good-token"}).json()
    with client.db() as db:
        trip = Trip(user_id=user["user_id"], flight_number="KE2129", flight_date=service.utcnow().date(),
                    departure_at=service.utcnow() + timedelta(hours=12), airline_code="KE", gate="23",
                    departure_airport_code=None, arrival_airport_code=None)
        setting = NotificationSetting(trip=trip, notification_type=kind,
                                      scheduled_at=service.utcnow() - timedelta(minutes=1),
                                      delivery_method="kakao", recipient_reference="kakao:test",
                                      receive_consent=True, setting_status=status)
        db.add(setting)
        db.commit()
        return setting.notification_id, trip.trip_id


@pytest.mark.parametrize("kind,page", [("checkin", "result"), ("departure", "departure"),
                                       ("seat_reminder", "seats"), ("flight_change", "result")])
def test_notification_opens_its_own_trip_and_destination(client, monkeypatch, kind, page):
    monkeypatch.setenv("FRONTEND_URL", "https://airport.example/")
    nid, tid = notification(client, kind)
    with client.db() as db:
        content = messages.build(db.get(NotificationSetting, nid))
    url = urlsplit(content["link"])
    assert url.netloc == "airport.example"
    assert url.fragment == f"notification?notification_id={nid}"
    assert "KE2129" not in content["link"]
    response = client.get(f"/api/notifications/{nid}/context")
    assert response.status_code == 200
    result = response.json()
    assert result["page"] == page and result["notification_type"] == kind
    assert result["trip"]["trip_id"] == tid and result["trip"]["flight_number"] == "KE2129"
    assert result["trip"]["departure_at"].endswith("Z")
    with client.db() as db:
        assert db.get(NotificationSetting, nid).setting_status == "expired"
        assert db.scalar(select(NotificationDelivery)) is None


def test_notification_context_requires_its_owner(client):
    nid, _ = notification(client)
    client.post("/api/auth/logout")
    assert client.get(f"/api/notifications/{nid}/context").status_code == 401
    client.post("/api/auth/google", json={"credential": "other-user"})
    assert client.get(f"/api/notifications/{nid}/context").status_code == 404
    assert client.get("/api/notifications/999999/context").status_code == 404


def test_notification_context_uses_sent_body_and_latest_saved_flight(client):
    nid, tid = notification(client, "flight_change")
    with client.db() as db:
        db.add(NotificationDelivery(notification_id=nid, event_key="gate:23:41",
                                   message_content={"title": "탑승구 변경", "body": "탑승구: 23 → 41", "link": "/#inbox"},
                                   delivery_status="sent"))
        db.get(Trip, tid).gate = "41"
        db.commit()
    context = client.get(f"/api/notifications/{nid}/context").json()
    assert context["body"] == "탑승구: 23 → 41"
    assert context["trip"]["gate"] == "41"
    assert client.get("/api/notifications/inbox").json()[0]["notification_id"] == nid


def test_deleted_trip_link_is_not_replaced_by_another_trip(client):
    nid, tid = notification(client)
    assert client.delete(f"/api/trips/{tid}").status_code == 204
    assert client.get(f"/api/notifications/{nid}/context").status_code == 404


def test_kakao_callback_preserves_notification_destination(client, monkeypatch):
    from app.auth import kakao
    monkeypatch.setenv("KAKAO_REST_API_KEY", "rest-key")
    monkeypatch.setenv("KAKAO_REDIRECT_URI", "http://localhost/api/auth/kakao/callback")
    monkeypatch.setenv("FRONTEND_URL", "https://airport.example")
    monkeypatch.setattr(kakao, "exchange_code", lambda code: {"access_token": "test-only", "scope": "talk_message"})
    monkeypatch.setattr(kakao, "fetch_profile", lambda token: {"id": "999"})
    next_path = "/#notification?notification_id=42"
    response = client.get("/api/auth/kakao/login", params={"next": next_path}, follow_redirects=False)
    state = parse_qs(urlsplit(response.headers["location"]).query)["state"][0]
    callback = client.get("/api/auth/kakao/callback", params={"code": "fake", "state": state}, follow_redirects=False)
    assert callback.headers["location"] == "https://airport.example" + next_path
