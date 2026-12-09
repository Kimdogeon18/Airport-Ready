"""AI transport is mocked. These tests never call the paid provider."""
from types import SimpleNamespace
from contextlib import nullcontext
import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from app import ai_seats

CANDIDATE = {"seats": ["29A", "29B"], "area": "앞", "details": [
    {"seat": "29A", "position": "창가", "notes": ["화장실까지 2.5열"]},
    {"seat": "29B", "position": "가운데", "notes": []}]}
BODY = {"passengers": [["window"], []], "avoid": ["loud"],
        "candidates": [CANDIDATE, {"seats": ["43A", "43B"], "area": "뒤"}]}


def client():
    app = FastAPI()
    app.include_router(ai_seats.router)
    return TestClient(app)


def test_no_key_is_503_and_config_contains_no_secret(monkeypatch):
    monkeypatch.setattr(ai_seats.settings, "get", lambda name, default="": "" if name == "ANTHROPIC_API_KEY" else default)
    assert client().get("/api/seat-recommendations/ai/config").json() == {"configured": False}
    assert client().post("/api/seat-recommendations/ai", json=BODY).status_code == 503


def test_reasons_do_not_change_code_rank_and_prompt_has_facts(monkeypatch):
    sent = []
    monkeypatch.setattr(ai_seats, "ask_ai", lambda prompt: sent.append(prompt) or {"picks": [
        {"candidate": 2, "reason": "뒤쪽 창가석이에요"}, {"candidate": 2, "reason": "중복"},
        {"candidate": 9, "reason": "범위 밖"}, {"candidate": True, "reason": "잘못된 순위"},
        {"candidate": 1, "reason": "화장실까지 2.5열인 창가석이에요"}]})
    result = client().post("/api/seat-recommendations/ai", json=BODY)
    assert result.status_code == 200
    assert result.json()["picks"] == [
        {"index": 1, "reason": "뒤쪽 창가석이에요"},
        {"index": 0, "reason": "화장실까지 2.5열인 창가석이에요"}]
    assert "29A(창가, 화장실까지 2.5열)" in sent[0]
    assert "엔진 소음이 큰 자리" in sent[0] and "순위를 바꾸거나 빼지 말고" in sent[0]


@pytest.mark.parametrize("raw", [None, [], {"picks": None}, {"picks": [None, {"candidate": "2"}]}])
def test_bad_ai_output_is_empty(raw):
    assert ai_seats.clean(raw, 2) == {"picks": []}


@pytest.mark.parametrize("changes", [
    {"passengers": [["unknown"], []]}, {"avoid": ["unknown"]},
    {"candidates": [{**CANDIDATE, "seats": ["29A", "29A"]}]},
    {"candidates": [{**CANDIDATE, "seats": ["29A"]}]},
    {"candidates": [{**CANDIDATE, "details": [{"seat": "99Z"}]}]},
    {"candidates": [CANDIDATE] * 4},
])
def test_invalid_inputs_are_rejected_before_calling_ai(monkeypatch, changes):
    monkeypatch.setattr(ai_seats, "ask_ai", lambda _: pytest.fail("provider must not be called"))
    assert client().post("/api/seat-recommendations/ai", json={**BODY, **changes}).status_code == 422


def stub_provider(monkeypatch, create):
    client = SimpleNamespace(messages=SimpleNamespace(create=create))
    monkeypatch.setattr(ai_seats.settings, "get", lambda name, default="": "test-key" if name == "ANTHROPIC_API_KEY" else default)
    monkeypatch.setattr(ai_seats.anthropic, "Anthropic", lambda **kwargs: nullcontext(client))


def test_claude_request_and_response_without_real_network(monkeypatch):
    captured = {}
    def create(**kwargs):
        captured.update(kwargs)
        return SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text='{"picks":[]}')])
    stub_provider(monkeypatch, create)
    assert ai_seats.ask_ai("test") == {"picks": []}
    assert captured["output_config"]["format"]["schema"] == ai_seats.SCHEMA
    assert captured["model"] == "claude-opus-5-5"


@pytest.mark.parametrize("error_class, status, expected", [
    (ai_seats.anthropic.BadRequestError, 400, 502),
    (ai_seats.anthropic.AuthenticationError, 401, 502),
    (ai_seats.anthropic.PermissionDeniedError, 403, 502),
    (ai_seats.anthropic.NotFoundError, 404, 502),
    (ai_seats.anthropic.RateLimitError, 429, 429),
    (ai_seats.anthropic.InternalServerError, 500, 502),
])
def test_claude_errors_are_sanitized(monkeypatch, error_class, status, expected):
    def create(**kwargs):
        response = httpx.Response(status, request=httpx.Request("POST", "https://api.anthropic.com/v1/messages"))
        raise error_class("test-key", response=response, body=None)
    stub_provider(monkeypatch, create)
    response = client().post("/api/seat-recommendations/ai", json=BODY)
    assert response.status_code == expected
    assert "test-key" not in response.text


@pytest.mark.parametrize("text, stop_reason", [('{}', 'max_tokens'), ('[]', 'end_turn'), ('invalid', 'end_turn')])
def test_incomplete_claude_outputs(monkeypatch, text, stop_reason):
    stub_provider(monkeypatch, lambda **kwargs: SimpleNamespace(
        stop_reason=stop_reason, content=[SimpleNamespace(type="text", text=text)]))
    assert client().post("/api/seat-recommendations/ai", json=BODY).status_code == 502


def test_claude_timeout(monkeypatch):
    def create(**kwargs):
        raise ai_seats.anthropic.APITimeoutError(request=httpx.Request("POST", "https://api.anthropic.com/v1/messages"))
    stub_provider(monkeypatch, create)
    assert client().post("/api/seat-recommendations/ai", json=BODY).status_code == 504


@pytest.mark.parametrize("message, nested, expected", [
    ("Your credit balance is too low to access the API.", True, "크레딧이 부족"),
    ("Insufficient credits", False, "크레딧이 부족"),
    ("output_config schema is not supported", True, "응답 형식 설정"),
    ("model is not supported", False, "모델 설정"),
    ("Invalid parameter test-key", False, "요청이 거절"),
])
def test_bad_requests_explain_provider_reason_without_key(monkeypatch, message, nested, expected):
    def create(**kwargs):
        response = httpx.Response(400, request=httpx.Request("POST", "https://api.anthropic.com/v1/messages"))
        error = {"message": message}
        raise ai_seats.anthropic.BadRequestError(message, response=response, body={"error": error} if nested else error)
    stub_provider(monkeypatch, create)
    response = client().post("/api/seat-recommendations/ai", json=BODY)
    assert response.status_code == 502
    assert expected in response.json()["detail"]
    assert "test-key" not in response.text
