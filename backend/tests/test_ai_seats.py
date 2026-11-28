"""Claude 좌석 추천 API: 키 없을 때·답 정리·프롬프트에 조건과 후보가 들어가는지 (실제 Claude 는 부르지 않는다)."""
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import ai_seats

CANDIDATE = {"seats": ["29A", "29B"], "score": 72, "parts": {"lav": 80, "quiet": 72, "door": 80}}
BODY = {"passengers": [["window"], ["nope"]], "weights": {"lav": 0.6, "quiet": 0.4},
        "candidates": [CANDIDATE, {**CANDIDATE, "seats": ["43A", "43B"], "score": 61.5}]}


def client():
    app = FastAPI()
    app.include_router(ai_seats.router)
    return TestClient(app)


def test_no_key_is_503(monkeypatch):
    monkeypatch.setattr(ai_seats.settings, "get", lambda name, default="": "" if name == "ANTHROPIC_API_KEY" else default)
    assert client().post("/api/seat-recommendations/ai", json=BODY).status_code == 503


def test_picks_are_cleaned_and_prompt_has_everything(monkeypatch):
    sent = []
    monkeypatch.setattr(ai_seats, "ask_ai", lambda prompt: sent.append(prompt) or {"picks": [
        {"candidate": 2, "reason": "소음 우선"}, {"candidate": 2, "reason": "중복"}, {"candidate": 9, "reason": "범위 밖"},
        {"candidate": 1, "reason": "점수 1위"}]})
    r = client().post("/api/seat-recommendations/ai", json=BODY).json()
    assert r == {"picks": [{"index": 1, "reason": "소음 우선"}, {"index": 0, "reason": "점수 1위"}]}
    prompt = sent[0]
    assert "승객 1: 창가석; 승객 2: 없음" in prompt and "nope" not in prompt
    assert "화장실 가까움 60%, 엔진 소음 적음 40%" in prompt
    assert "1. 승객 1 29A, 승객 2 29B | score 72.0 | 화장실 가까움 80" in prompt and "2. 승객 1 43A" in prompt


def test_too_many_candidates_rejected():
    assert client().post("/api/seat-recommendations/ai", json={**BODY, "candidates": [CANDIDATE] * 16}).status_code == 422
