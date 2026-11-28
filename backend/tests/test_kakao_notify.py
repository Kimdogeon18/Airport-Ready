"""
카카오 로그인 + 로그인 방식별 알림(구글→Gmail, 카카오→카카오톡) 테스트. 외부 서버는 가짜로 바꾼다.
"""
from datetime import timedelta
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import pytest
from sqlalchemy import select

from app.auth import kakao, service
from app.auth.kakao import exchange_code as exchange_kakao_code
from app.models import KakaoToken, NotificationDelivery, NotificationSetting, Trip, User
from app.notify import dispatcher, senders

KAKAO_TOKENS = {"access_token": "kakao-access", "refresh_token": "kakao-refresh", "expires_in": 21599,
                "refresh_token_expires_in": 5183999, "scope": "profile_nickname talk_message"}


@pytest.fixture()
def kakao_env(monkeypatch):
    env = {"KAKAO_REST_API_KEY": "rest-key", "KAKAO_REDIRECT_URI": "http://localhost:8000/api/auth/kakao/callback",
           "FRONTEND_URL": "http://localhost:5173"}
    real_get = kakao.settings.get
    monkeypatch.setattr(kakao.settings, "get", lambda n, d="": env.get(n, real_get(n, d)))
    monkeypatch.setattr(kakao, "exchange_code", lambda code: dict(KAKAO_TOKENS) if code == "good-code" else
                        (_ for _ in ()).throw(service.AuthError("bad code")))
    monkeypatch.setattr(kakao, "fetch_profile", lambda access: {"id": "4242", "nickname": "카카오사용자"})
    return env


@pytest.fixture()
def outbox(monkeypatch):
    sent = []
    monkeypatch.setenv("MAIL_USERNAME", "sender@example.invalid")
    monkeypatch.setenv("MAIL_PASSWORD", "test-only")
    monkeypatch.setattr(senders, "send_email", lambda to, subject, body, link=None: sent.append(("email", to, subject)) or "ok")
    monkeypatch.setattr(senders, "send_kakao", lambda db, user, title, body, link=None: sent.append(("kakao", user.kakao_id, title)) or "ok")
    return sent


def kakao_login(client):
    r = client.get("/api/auth/kakao/login?next=/trips/1", follow_redirects=False)
    assert r.status_code == 302 and r.headers["location"].startswith("https://kauth.kakao.com/oauth/authorize")
    params = parse_qs(urlsplit(r.headers["location"]).query)
    assert "scope" not in params and "prompt" not in params
    state = r.cookies["ar_kakao_state"].split(".")[0]
    return client.get(f"/api/auth/kakao/callback?code=good-code&state={state}", follow_redirects=False)


def add_trip(client, user_id, hours_ahead=72, airline="KE"):
    with client.db() as db:
        t = Trip(user_id=user_id, flight_number="KE081", flight_date=(service.utcnow() + timedelta(hours=hours_ahead)).date(),
                 departure_at=service.utcnow() + timedelta(hours=hours_ahead), airline_code=airline, gate="23")
        db.add(t)
        db.commit()
        return t.trip_id


# ---------------------------------------------------------------- 카카오 로그인

def test_kakao_login_creates_user_and_token(client, kakao_env):
    r = kakao_login(client)
    assert r.status_code == 302 and r.headers["location"] == "http://localhost:5173/trips/1"
    me = client.get("/api/auth/me").json()
    assert me["auth_provider"] == "kakao" and me["display_name"] == "카카오사용자" and me["notify_channel"] == "kakao"
    with client.db() as db:
        tok = db.scalar(select(KakaoToken))
        assert tok.can_send_talk() and tok.refresh_token == "kakao-refresh"


def test_kakao_state_mismatch_rejected(client, kakao_env):
    client.get("/api/auth/kakao/login", follow_redirects=False)
    r = client.get("/api/auth/kakao/callback?code=good-code&state=forged", follow_redirects=False)
    assert "login_error" in r.headers["location"]
    assert client.get("/api/auth/me").status_code == 401


def test_kakao_open_redirect_blocked(client, kakao_env):
    r = client.get("/api/auth/kakao/login?next=//evil.example.com", follow_redirects=False)
    state = r.cookies["ar_kakao_state"].split(".")[0]
    r = client.get(f"/api/auth/kakao/callback?code=good-code&state={state}", follow_redirects=False)
    assert r.headers["location"] == "http://localhost:5173/#login"


def test_kakao_relogin_same_user(client, kakao_env):
    kakao_login(client)
    kakao_login(client)
    with client.db() as db:
        assert len(db.scalars(select(User)).all()) == 1


def test_switching_kakao_accounts_requests_fresh_login(client, kakao_env, monkeypatch):
    kakao_login(client)
    first_account = client.get("/api/auth/me").json()["user_id"]

    login = client.get("/api/auth/kakao/login?switch_account=true", follow_redirects=False)
    params = parse_qs(urlsplit(login.headers["location"]).query)
    assert params["prompt"] == ["login"]
    assert "scope" not in params
    monkeypatch.setattr(kakao, "fetch_profile", lambda access: {"id": "8080", "nickname": "다른 계정"})

    callback = client.get("/api/auth/kakao/callback", params={"code": "good-code", "state": params["state"][0]},
                          follow_redirects=False)

    assert callback.headers["location"] == "http://localhost:5173/#login"
    account = client.get("/api/auth/me").json()
    assert account["user_id"] != first_account
    assert account["display_name"] == "다른 계정"


def test_existing_kakao_user_can_add_talk_consent(client, kakao_env, outbox, monkeypatch):
    monkeypatch.setattr(kakao, "exchange_code", lambda code: {**KAKAO_TOKENS, "scope": "profile_nickname"})
    kakao_login(client)
    session_cookie = client.cookies["ar_session"]
    assert client.get("/api/auth/me").json()["notify_channel"] is None

    response = client.get("/api/auth/kakao/talk-consent", follow_redirects=False)
    params = parse_qs(urlsplit(response.headers["location"]).query)
    assert params["scope"] == ["talk_message"]
    monkeypatch.setattr(kakao, "exchange_code", lambda code: KAKAO_TOKENS)
    callback = client.get("/api/auth/kakao/callback", params={"code": "good-code", "state": params["state"][0]},
                          follow_redirects=False)

    assert callback.headers["location"] == "http://localhost:5173/#alerts"
    assert client.cookies["ar_session"] == session_cookie
    assert client.get("/api/auth/me").json()["notify_channel"] == "kakao"
    assert client.post("/api/notifications/test").json()["delivery_method"] == "kakao"
    assert outbox[0][:2] == ("kakao", "4242")


def test_talk_consent_does_not_switch_to_a_different_kakao_account(client, kakao_env, monkeypatch):
    kakao_login(client)
    response = client.get("/api/auth/kakao/talk-consent", follow_redirects=False)
    state = parse_qs(urlsplit(response.headers["location"]).query)["state"][0]
    monkeypatch.setattr(kakao, "fetch_profile", lambda access: {"id": "different-account", "nickname": "다른 계정"})

    callback = client.get("/api/auth/kakao/callback", params={"code": "good-code", "state": state}, follow_redirects=False)

    assert "login_error" in parse_qs(urlsplit(callback.headers["location"]).query)
    assert urlsplit(callback.headers["location"]).fragment == "alerts"
    with client.db() as db:
        assert [user.kakao_id for user in db.scalars(select(User))] == ["4242"]


def test_team_kakao_login_reports_missing_secret_and_succeeds_with_it(client, kakao_env, monkeypatch):
    monkeypatch.setattr(kakao, "exchange_code", exchange_kakao_code)

    class TokenResponse:
        def __init__(self, status, payload):
            self.status_code = status
            self.payload = payload

        def json(self):
            return self.payload

    def grant_token(url, *, data, timeout):
        assert url == kakao.TOKEN
        assert data["redirect_uri"] == kakao_env["KAKAO_REDIRECT_URI"]
        if data.get("client_secret") != "test-secret":
            return TokenResponse(401, {"error_code": "KOE010", "error_description": "private provider details"})
        return TokenResponse(200, KAKAO_TOKENS)

    monkeypatch.setattr(kakao.requests, "post", grant_token)
    monkeypatch.delenv("KAKAO_CLIENT_SECRET", raising=False)
    failed = kakao_login(client)
    message = parse_qs(urlsplit(failed.headers["location"]).query)["login_error"][0]
    assert "KOE010" in message and "KAKAO_CLIENT_SECRET" in message
    assert "private provider details" not in message
    assert client.get("/api/auth/me").status_code == 401

    monkeypatch.setenv("KAKAO_CLIENT_SECRET", "test-secret")
    assert kakao_login(client).headers["location"] == "http://localhost:5173/trips/1"
    assert client.get("/api/auth/me").json()["auth_provider"] == "kakao"


# ---------------------------------------------------------------- 로그인 방식별 알림

def test_google_user_gets_email(client, outbox):
    uid = client.post("/api/auth/google", json={"credential": "good-token"}).json()["user_id"]
    assert client.get("/api/auth/me").json()["notify_channel"] == "email"
    r = client.post("/api/notifications/test")
    assert r.status_code == 200 and r.json()["delivery_method"] == "email"
    assert outbox == [("email", "a@example.com", "✈️ Airport Ready 테스트 알림")]


def test_kakao_user_gets_kakaotalk(client, kakao_env, outbox):
    kakao_login(client)
    r = client.post("/api/notifications/test")
    assert r.json()["delivery_method"] == "kakao"
    assert outbox[0][0] == "kakao" and outbox[0][1] == "4242"


def test_google_user_without_verified_email_has_no_channel(client, outbox):
    client.post("/api/auth/google", json={"credential": "unverified-email"})
    assert client.get("/api/auth/me").json()["notify_channel"] is None
    assert client.post("/api/notifications/test").status_code == 502


def test_missing_smtp_uses_the_inbox(client, monkeypatch):
    monkeypatch.delenv("MAIL_USERNAME", raising=False)
    monkeypatch.delenv("MAIL_PASSWORD", raising=False)
    user = client.post("/api/auth/google", json={"credential": "good-token"}).json()
    assert user["notify_channel"] is None
    trip_id = add_trip(client, user["user_id"])
    response = client.post("/api/notifications", json={
        "trip_id": trip_id, "notification_type": "checkin", "receive_consent": True,
    })
    assert response.status_code == 201
    assert response.json()["delivery_method"] == "in_app"


# ---------------------------------------------------------------- 알림 신청 (UC-04)

def test_create_checkin_notification_time(client, outbox):
    uid = client.post("/api/auth/google", json={"credential": "good-token"}).json()["user_id"]
    tid = add_trip(client, uid, hours_ahead=72, airline="KE")
    r = client.post("/api/notifications", json={"trip_id": tid, "notification_type": "checkin",
                                                "lead_minutes": 10, "receive_consent": True})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["delivery_method"] == "email"
    with client.db() as db:
        trip = db.get(Trip, tid)
        s = db.get(NotificationSetting, body["notification_id"])
        assert s.scheduled_at == trip.departure_at - timedelta(hours=48, minutes=10)  # 대한항공: 출발 48시간 전 체크인 시작


def test_create_requires_consent_and_owner(client):
    uid = client.post("/api/auth/google", json={"credential": "good-token"}).json()["user_id"]
    tid = add_trip(client, uid)
    assert client.post("/api/notifications", json={"trip_id": tid, "notification_type": "checkin"}).status_code == 422
    client.post("/api/auth/logout")
    client.post("/api/auth/google", json={"credential": "other-user"})
    r = client.post("/api/notifications", json={"trip_id": tid, "notification_type": "checkin", "receive_consent": True})
    assert r.status_code == 404  # 남의 여행은 없는 것처럼


def test_past_time_rejected(client):
    uid = client.post("/api/auth/google", json={"credential": "good-token"}).json()["user_id"]
    tid = add_trip(client, uid, hours_ahead=10)  # 체크인 시작(48시간 전)이 이미 지남
    r = client.post("/api/notifications", json={"trip_id": tid, "notification_type": "checkin", "receive_consent": True})
    assert r.status_code == 409


# ---------------------------------------------------------------- 발송 (UC-05)

def _due_setting(client, uid, minutes_ago=1):
    tid = add_trip(client, uid)
    with client.db() as db:
        s = NotificationSetting(trip_id=tid, notification_type="checkin",
                                scheduled_at=service.utcnow() - timedelta(minutes=minutes_ago),
                                delivery_method="email", recipient_reference="a@example.com",
                                receive_consent=True, setting_status="active")
        db.add(s)
        db.commit()
        return s.notification_id


def test_dispatcher_sends_once(client, outbox):
    uid = client.post("/api/auth/google", json={"credential": "good-token"}).json()["user_id"]
    nid = _due_setting(client, uid)
    with client.db() as db:
        assert dispatcher.run_due(db)["sent"] == 1
        assert dispatcher.run_due(db)["sent"] == 0  # 두 번째엔 안 보냄
        d = db.scalar(select(NotificationDelivery).where(NotificationDelivery.notification_id == nid))
        assert d.delivery_status == "sent" and "체크인" in d.message_content["title"]
        assert db.get(NotificationSetting, nid).setting_status == "expired"
    assert len(outbox) == 1


def test_dispatcher_skips_disabled_and_too_late(client, outbox):
    uid = client.post("/api/auth/google", json={"credential": "good-token"}).json()["user_id"]
    late = _due_setting(client, uid, minutes_ago=300)
    off = _due_setting(client, uid)
    assert client.delete(f"/api/notifications/{off}").status_code == 204
    with client.db() as db:
        stats = dispatcher.run_due(db)
        assert stats["expired"] == 1 and stats["sent"] == 0
        assert db.get(NotificationSetting, late).setting_status == "expired"
    assert outbox == []


def test_dispatcher_records_failure(client, monkeypatch):
    monkeypatch.setenv("MAIL_USERNAME", "sender@example.invalid")
    monkeypatch.setenv("MAIL_PASSWORD", "test-only")
    uid = client.post("/api/auth/google", json={"credential": "good-token"}).json()["user_id"]
    nid = _due_setting(client, uid)

    def boom(*a, **k):
        raise senders.SendError("메일 로그인 실패 (앱 비밀번호 확인)")
    monkeypatch.setattr(senders, "send_email", boom)
    with client.db() as db:
        assert dispatcher.run_due(db)["failed"] == 1
        d = db.scalar(select(NotificationDelivery).where(NotificationDelivery.notification_id == nid))
        assert d.delivery_status == "failed" and "앱 비밀번호" in d.result_message


def test_flight_change_notice(client, outbox):
    uid = client.post("/api/auth/google", json={"credential": "good-token"}).json()["user_id"]
    tid = add_trip(client, uid)
    client.post("/api/notifications", json={"trip_id": tid, "notification_type": "flight_change", "receive_consent": True})
    with client.db() as db:
        trip = db.get(Trip, tid)
        assert dispatcher.notify_flight_change(db, trip, {"게이트": "23 → 41"}) == 1
        assert dispatcher.notify_flight_change(db, trip, {"게이트": "23 → 41"}) == 0  # 같은 변경은 한 번만
    assert outbox[0][2].startswith("⚠️ KE081")


# ---------------------------------------------------------------- 카카오톡 실제 요청 모양 (네트워크 없이)

def test_kakao_test_send_explains_when_account_cannot_use_talk(client, kakao_env, monkeypatch):
    kakao_login(client)
    response = SimpleNamespace(status_code=400, headers={"content-type": "application/json"},
                               json=lambda: {"code": -501})
    monkeypatch.setattr(senders.requests, "post", lambda *args, **kwargs: response)

    result = client.post("/api/notifications/test")

    assert result.status_code == 502
    assert "카카오톡 이용 상태" in result.json()["detail"]
    assert "-501" in result.json()["detail"]


def test_send_kakao_refreshes_on_401(client, kakao_env, monkeypatch):
    kakao_login(client)
    calls = []

    class R:
        def __init__(self, code, body):
            self.status_code, self._b, self.headers = code, body, {"content-type": "application/json"}

        def json(self):
            return self._b

    def fake_post(url, headers=None, data=None, timeout=None):
        calls.append(headers["Authorization"])
        return R(401, {"code": -401}) if len(calls) == 1 else R(200, {"result_code": 0})

    def fake_refresh(token):
        token.access_token = "new-access"
    monkeypatch.setattr(senders.requests, "post", fake_post)
    monkeypatch.setattr(kakao, "refresh", fake_refresh)
    with client.db() as db:
        user = db.scalar(select(User).where(User.kakao_id == "4242"))
        assert senders.send_kakao(db, user, "제목", "본문") == "카카오톡 나에게 보내기 성공"
    assert calls == ["Bearer kakao-access", "Bearer new-access"]
