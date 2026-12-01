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
    assert "1. 승객 1 29A, 승객 2 29B | score 72.0 | 평균 화장실 가까움 80" in prompt and "2. 승객 1 43A" in prompt


def test_too_many_candidates_rejected():
    assert client().post("/api/seat-recommendations/ai", json={**BODY, "candidates": [CANDIDATE] * 16}).status_code == 422


def test_prompt_has_seat_breakdown_and_avoid(monkeypatch):
    sent = []
    monkeypatch.setattr(ai_seats, "ask_ai", lambda prompt: sent.append(prompt) or {"picks": [{"candidate": 1, "reason": "감점 없음"}]})
    detailed = {**CANDIDATE, "split": 4, "details": [
        {"seat": "29A", "position": "창가", "score": 70.7, "notes": ["아기 요람 근처 -6"]},
        {"seat": "29B", "position": "가운데", "score": 58.7, "notes": ["가운데 자리 -12", "레그룸 +6"]}]}
    r = client().post("/api/seat-recommendations/ai", json={**BODY, "avoid": ["lavatory", "recline", "??"], "candidates": [detailed]})
    assert r.json() == {"picks": [{"index": 0, "reason": "감점 없음"}]}
    prompt = sent[0]
    assert "[피하고 싶은 자리 (이미 뺌)] 화장실 바로 옆, 등받이 제한" in prompt
    assert "승객 1 29A(창가 70.7점: 아기 요람 근처 -6), 승객 2 29B(가운데 58.7점: 가운데 자리 -12, 레그룸 +6)" in prompt
    assert "거리 감점 -4" in prompt
