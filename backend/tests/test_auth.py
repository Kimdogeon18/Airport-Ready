"""
구글 로그인 API 테스트. 실제 구글 서버 대신 토큰 확인 함수를 가짜로 바꿔서 DB·세션·쿠키 흐름을 확인한다.

    cd backend
    python -m pytest tests -q
"""
from datetime import timedelta

import pytest
from sqlalchemy import func, select

from app.auth import service
from app.models import User, UserSession


def test_login_creates_user_and_session(client):
    r = client.post("/api/auth/google", json={"credential": "good-token"})
    assert r.status_code == 200
    assert r.json()["display_name"] == "테스트 사용자"
    assert "ar_session" in r.cookies
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie
    with client.db() as db:
        s = db.scalar(select(UserSession))
        assert s.token_hash != r.cookies["ar_session"] and len(s.token_hash) == 64  # 원문 대신 해시만 저장


def test_me_and_logout(client):
    assert client.get("/api/auth/me").status_code == 401
    client.post("/api/auth/google", json={"credential": "good-token"})
    me = client.get("/api/auth/me")
    assert me.status_code == 200 and me.json()["email"] == "a@example.com"
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/auth/me").status_code == 401


def test_same_google_account_is_one_user(client):
    client.post("/api/auth/google", json={"credential": "good-token"})
    r = client.post("/api/auth/google", json={"credential": "renamed"})
    assert r.json()["display_name"] == "이름 바뀜"
    with client.db() as db:
        assert db.scalar(select(func.count()).select_from(User)) == 1
        assert db.scalar(select(func.count()).select_from(UserSession)) == 2


def test_unverified_email_not_stored(client):
    r = client.post("/api/auth/google", json={"credential": "unverified-email"})
    assert r.status_code == 200 and r.json()["email"] is None


def test_bad_token_rejected(client):
    r = client.post("/api/auth/google", json={"credential": "forged"})
    assert r.status_code == 401
    assert "ar_session" not in r.cookies


def test_expired_session_rejected(client):
    client.post("/api/auth/google", json={"credential": "good-token"})
    with client.db() as db:
        s = db.scalar(select(UserSession))
        s.expires_at = service.utcnow() - timedelta(seconds=1)
        db.commit()
    assert client.get("/api/auth/me").status_code == 401


def test_missing_client_id_is_503(monkeypatch):
    monkeypatch.setattr(service.settings, "get", lambda name, default="": "")
    with pytest.raises(service.AuthConfigError):
        service.verify_google_credential("anything")


def test_real_verifier_rejects_garbage(monkeypatch):
    # 실제 google-auth 검증 경로: 형식이 틀린 토큰은 네트워크 호출 전에 거절된다
    monkeypatch.setattr(service.settings, "get", lambda name, default="": "dummy.apps.googleusercontent.com")
    with pytest.raises(service.AuthError):
        service.verify_google_credential("not-a-jwt")
