"""Gemini 좌석 추천 API: 키 없을 때·답 모양 정리·프롬프트에 조건이 들어가는지 (실제 Gemini 는 부르지 않는다)."""
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import ai_seats

BODY = {"pattern": [2], "passengers": [["window"], []], "priorities": ["window", "nope"],
        "seats": "1-28: A(W)B(M)C(A) | D(A)E(M)F(W)"}


def client():
    app = FastAPI()
    app.include_router(ai_seats.router)
    return TestClient(app)


def test_no_key_is_503(monkeypatch):
    monkeypatch.setattr(ai_seats.settings, "get", lambda name, default="": "" if name == "GEMINI_API_KEY" else default)
    assert client().post("/api/seat-recommendations/ai", json=BODY).status_code == 503


def test_answer_is_cleaned(monkeypatch):
    sent = []
    monkeypatch.setattr(ai_seats, "ask_gemini", lambda prompt: sent.append(prompt) or {
        "assignments": [{"passenger": 2, "seat": "1-28b"}, {"passenger": 1, "seat": "28A"}, {"passenger": 9, "seat": "1A"}],
        "reason": "창가와 바로 옆자리예요."})
    r = client().post("/api/seat-recommendations/ai", json=BODY).json()
    assert r == {"seats": ["28A", "28B"], "reason": "창가와 바로 옆자리예요."}
    assert "승객 1: window; 승객 2: 없음" in sent[0] and "['window']" in sent[0] and "nope" not in sent[0]
    assert "1-28: A(W)B(M)C(A)" in sent[0]


def test_missing_seat_stays_empty(monkeypatch):
    monkeypatch.setattr(ai_seats, "ask_gemini", lambda prompt: {"assignments": [], "reason": "조건에 맞는 자리가 없어요."})
    assert client().post("/api/seat-recommendations/ai", json=BODY).json()["seats"] == [None, None]
