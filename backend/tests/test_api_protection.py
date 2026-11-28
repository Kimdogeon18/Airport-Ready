from fastapi.testclient import TestClient

from app import settings
from app.main import app
from app.notify import router as notification_routes


def test_cross_site_request_is_rejected_before_the_route(monkeypatch):
    monkeypatch.setenv("FRONTEND_URL", "https://airport.example")
    client = TestClient(app)

    response = client.post(
        "/api/auth/google",
        headers={"Origin": "https://untrusted.example", "Sec-Fetch-Site": "cross-site"},
    )

    assert response.status_code == 403
    assert response.headers["cache-control"] == "no-store"

    allowed = client.post("/api/auth/google", headers={"Origin": "https://airport.example"})
    assert allowed.status_code == 422
    assert allowed.headers["referrer-policy"] == "no-referrer"


def test_https_frontend_enables_secure_cookies_even_without_flag(client, monkeypatch):
    monkeypatch.setenv("FRONTEND_URL", "https://airport.example")
    monkeypatch.delenv("COOKIE_SECURE", raising=False)

    assert settings.secure_cookies()
    response = client.post("/api/auth/google", json={"credential": "good-token"})
    assert response.status_code == 200
    assert "; Secure" in response.headers["set-cookie"]


def test_test_notification_has_a_cooldown_per_account(client, monkeypatch):
    monkeypatch.setattr(notification_routes, "send_to_user", lambda *_: ("email", "sent"))
    client.post("/api/auth/google", json={"credential": "good-token"})

    assert client.post("/api/notifications/test").status_code == 200
    repeated = client.post("/api/notifications/test")
    assert repeated.status_code == 429
    assert repeated.headers["retry-after"] == "60"

    client.post("/api/auth/google", json={"credential": "other-user"})
    assert client.post("/api/notifications/test").status_code == 200
