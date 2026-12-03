"""Claude 추천 이유 API: 키 없을 때·답 정리·프롬프트에 조건과 좌석 정보가 들어가는지 (실제 Claude 는 부르지 않는다)."""
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import ai_seats

PICK = {"seats": ["30C"], "area": "앞", "details": [
    {"seat": "30C", "position": "통로", "notes": ["화장실까지 2.5열", "엔진 조용함 56점"]}]}
BODY = {"passengers": [["aisle", "nearLavatory", "nope"]], "avoid": ["lavatory", "loud", "??"],
        "candidates": [PICK, {**PICK, "seats": ["48D"], "area": "뒤", "details": []}]}


def client():
    app = FastAPI()
    app.include_router(ai_seats.router)
    return TestClient(app)


def test_no_key_is_503(monkeypatch):
    monkeypatch.setattr(ai_seats.settings, "get", lambda name, default="": "" if name == "ANTHROPIC_API_KEY" else default)
    assert client().post("/api/seat-recommendations/ai", json=BODY).status_code == 503


def test_reasons_are_cleaned_and_prompt_has_facts(monkeypatch):
    sent = []
    monkeypatch.setattr(ai_seats, "ask_ai", lambda prompt: sent.append(prompt) or {"picks": [
        {"candidate": 2, "reason": "뒤쪽 통로석이에요"}, {"candidate": 2, "reason": "중복"}, {"candidate": 9, "reason": "범위 밖"},
        {"candidate": 1, "reason": "화장실까지 2.5열인 통로석이에요"}]})
    r = client().post("/api/seat-recommendations/ai", json=BODY).json()
    assert r == {"picks": [{"index": 1, "reason": "뒤쪽 통로석이에요"}, {"index": 0, "reason": "화장실까지 2.5열인 통로석이에요"}]}
    prompt = sent[0]
    assert "승객 1: 통로석, 화장실 가까이(앞뒤 4~5열 안쪽)" in prompt and "nope" not in prompt
    assert "[피하고 싶은 자리 (이미 뺐거나 되도록 뒤로 보냄)] 화장실 바로 옆, 엔진 소음이 큰 자리" in prompt
    assert "1. 앞 구역 | 승객 1 30C(통로, 화장실까지 2.5열, 엔진 조용함 56점)" in prompt
    assert "2. 뒤 구역 | 승객 1 48D" in prompt


def test_more_than_three_rejected():
    assert client().post("/api/seat-recommendations/ai", json={**BODY, "candidates": [PICK] * 4}).status_code == 422
