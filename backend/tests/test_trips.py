"""내 항공편 저장 + 알림 신청 → 발송 → 받은 알림 흐름 테스트."""
from datetime import date, datetime, timedelta

from app.auth import service
from app.models import Airport, NotificationSetting, SeatLayout
from app.notify import dispatcher, senders


def login(client, who="good-token"):
    return client.post("/api/auth/google", json={"credential": who}).json()


def flight_payload(days_ahead=5, hhmm="10:30"):
    d = (datetime.utcnow() + timedelta(days=days_ahead)).date()
    return {"flight_number": "ke 081", "departure_date": d.isoformat(), "scheduled_departure": hhmm,
            "departure_airport": "ICN", "arrival_airport": "JFK", "terminal": "T2", "gate": "250",
            "aircraft_type": "77W", "status": "출발"}


def test_save_trip_requires_login(client):
    assert client.post("/api/trips", json=flight_payload()).status_code == 401


def test_save_trip_converts_kst_to_utc_and_upserts(client):
    with client.db() as db:
        db.add(Airport(airport_code="ICN", airport_name="인천국제공항", timezone="Asia/Seoul"))
        db.commit()
    login(client)
    r = client.post("/api/trips", json=flight_payload(hhmm="10:30"))
    assert r.status_code == 201, r.text
    t = r.json()
    assert t["flight_number"] == "KE081" and t["airline_code"] == "KE"
    assert t["departure_at"].endswith("T01:30:00Z")          # 한국 10:30 = UTC 01:30
    assert t["departure_airport"] == "ICN" and t["arrival_airport"] is None  # airports 에 없는 공항은 NULL
    r2 = client.post("/api/trips", json={**flight_payload(hhmm="11:10"), "gate": "251"})
    assert r2.json()["trip_id"] == t["trip_id"] and r2.json()["gate"] == "251"  # 같은 편명·날짜 → 갱신
    assert len(client.get("/api/trips").json()) == 1


def test_other_user_cannot_see_or_delete(client):
    login(client)
    tid = client.post("/api/trips", json=flight_payload()).json()["trip_id"]
    client.post("/api/auth/logout")
    login(client, "other-user")
    assert client.get("/api/trips").json() == []
    assert client.delete(f"/api/trips/{tid}").status_code == 404


def test_saved_trip_layout_can_return_to_common_mode(client):
    with client.db() as db:
        db.add_all([
            SeatLayout(airline_code="KE", aircraft_type="A380-800", layout_version="800-407"),
            SeatLayout(airline_code="KE", aircraft_type="A380-800", layout_version="800-495"),
        ])
        db.commit()
    login(client)
    payload = {**flight_payload(), "aircraft_type": "388", "flight_number": "AA081", "operating_flight": "KE081"}
    saved = client.post("/api/trips", json=payload)
    assert saved.status_code == 201
    trip = saved.json()
    assert trip["flight_number"] == "AA081" and trip["airline_code"] == "KE"
    assert trip["layout"]["reason"] == "multiple_layouts"
    path = f"/api/trips/{trip['trip_id']}"
    candidate = trip["layout"]["candidates"][0]
    assert candidate["airline_code"] == "KE"
    chosen = client.put(path + "/layout", json={"layout_id": candidate["layout_id"]})
    assert chosen.status_code == 200 and chosen.json()["layout_id"] == candidate["layout_id"]
    cleared = client.put(path + "/layout", json={"layout_id": None})
    assert cleared.status_code == 200 and cleared.json()["layout_id"] is None
    assert client.get(path + "/layouts").json()["selected_layout_id"] is None


def test_saved_trip_is_reused_when_reserving_an_alert(client):
    with client.db() as db:
        db.add(Airport(airport_code="ICN", airport_name="인천국제공항", timezone="Asia/Seoul"))
        db.commit()
    login(client)
    flight = flight_payload()
    saved = client.post("/api/trips", json=flight).json()
    reminder = client.post("/api/notifications/flight", json={
        "flight_number": "KE0081",
        "flight_date": flight["departure_date"],
        "departure_airport": "ICN",
        "arrival_airport": "JFK",
        "scheduled_departure": flight["scheduled_departure"],
        "notification_type": "seat_reminder",
        "receive_consent": True,
    })
    assert reminder.status_code == 201, reminder.text
    assert reminder.json()["trip_id"] == saved["trip_id"]
    assert len(client.get("/api/trips").json()) == 1


def test_full_flow_save_alert_send_inbox(client, monkeypatch):
    sent = []
    monkeypatch.setenv("MAIL_USERNAME", "sender@example.invalid")
    monkeypatch.setenv("MAIL_PASSWORD", "test-only")
    monkeypatch.setattr(senders, "send_email", lambda to, s, b, l=None: sent.append(s) or "ok")
    login(client)
    tid = client.post("/api/trips", json=flight_payload(days_ahead=3)).json()["trip_id"]
    r = client.post("/api/notifications", json={"trip_id": tid, "notification_type": "checkin", "receive_consent": True})
    assert r.status_code == 201, r.text
    assert client.get("/api/trips").json()[0]["active_notifications"] == 1
    # 발송 시각이 된 것으로 만들고 발송기 실행
    with client.db() as db:
        s = db.get(NotificationSetting, r.json()["notification_id"])
        s.scheduled_at = service.utcnow() - timedelta(minutes=1)
        db.commit()
        assert dispatcher.run_due(db)["sent"] == 1
    inbox = client.get("/api/notifications/deliveries").json()
    assert len(inbox) == 1 and inbox[0]["flight_number"] == "KE081" and inbox[0]["status"] == "sent"
    assert "체크인" in inbox[0]["title"] and inbox[0]["sent_at"]
    assert sent and "KE081" in sent[0]
    # 다른 사용자는 남의 받은 알림을 못 본다
    client.post("/api/auth/logout")
    login(client, "other-user")
    assert client.get("/api/notifications/deliveries").json() == []


def test_delete_trip_removes_its_alerts(client):
    login(client)
    tid = client.post("/api/trips", json=flight_payload(days_ahead=4)).json()["trip_id"]
    client.post("/api/notifications", json={"trip_id": tid, "notification_type": "checkin", "receive_consent": True})
    assert client.delete(f"/api/trips/{tid}").status_code == 204
    assert client.get("/api/notifications").json() == []
