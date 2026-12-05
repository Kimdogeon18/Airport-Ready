"""AI transport is mocked. These tests never call the paid provider."""
from types import SimpleNamespace
from contextlib import nullcontext
import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from app import ai_seats

CANDIDATE = {"seats": ["29A", "29B"], "score": 72, "parts": {"lav": 80, "quiet": 72, "door": None}}
BODY = {"passengers": [["window"], []], "weights": {"lav": 0.6, "quiet": 0.4},
        "candidates": [CANDIDATE, {**CANDIDATE, "seats": ["43A", "43B"], "score": 61.5}]}


def client():
    app = FastAPI()
    app.include_router(ai_seats.router)
    return TestClient(app)


def test_no_key_is_503_and_config_contains_no_secret(monkeypatch):
    monkeypatch.setattr(ai_seats.settings, "get", lambda name, default="": "" if name == "ANTHROPIC_API_KEY" else default)
    assert client().get("/api/seat-recommendations/ai/config").json() == {"configured": False}
    assert client().post("/api/seat-recommendations/ai", json=BODY).status_code == 503


def test_review_uses_only_given_candidates_and_server_facts(monkeypatch):
    sent = []
    monkeypatch.setattr(ai_seats, "ask_ai", lambda prompt: sent.append(prompt) or {"picks": [
        {"candidate": 2, "strength": "quiet", "tradeoff": "door", "reason": "made up 999"},
        {"candidate": 2}, {"candidate": 9}, {"candidate": True}, {"candidate": 1.5},
        {"candidate": 1, "strength": ["bad"]}]})
    result = client().post("/api/seat-recommendations/ai", json=BODY).json()
    assert [pick["index"] for pick in result["picks"]] == [1, 0]
    assert "72" in result["picks"][0]["reason"]
    assert "999" not in str(result) and "door" not in result["picks"][0]["reason"]
    assert '"door":null' in sent[0] and "43B" in sent[0]


@pytest.mark.parametrize("raw", [None, [], {"picks": None}, {"picks": [None, {"candidate": "2"}]}])
def test_bad_ai_output_is_empty(raw):
    assert ai_seats.clean(raw, ai_seats.AiSeatsIn(**BODY)) == {"picks": []}


@pytest.mark.parametrize("changes", [
    {"passengers": [["unknown"], []]},
    {"weights": {"quiet": float("inf")}},
    {"candidates": [{**CANDIDATE, "seats": ["29A", "29A"]}]},
    {"candidates": [{**CANDIDATE, "parts": {"lav": -1}}]},
    {"candidates": [CANDIDATE] * 16},
])
def test_invalid_inputs_are_rejected_before_calling_ai(monkeypatch, changes):
    monkeypatch.setattr(ai_seats, "ask_ai", lambda _: pytest.fail("provider must not be called"))
    # JSON cannot encode Infinity. Validate that case directly through the route.
    if changes.get("weights", {}).get("quiet") == float("inf"):
        with pytest.raises(Exception):
            ai_seats.recommend(ai_seats.AiSeatsIn(**{**BODY, **changes}))
    else:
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


def test_nullable_enum_uses_claude_compatible_anyof(monkeypatch):
    def check_schema(schema):
        if isinstance(schema, dict):
            if "enum" in schema:
                # Claude validates each enum against a single declared type.
                assert schema.get("type") == "string"
                assert all(isinstance(value, str) for value in schema["enum"])
            for value in schema.values():
                check_schema(value)
        elif isinstance(schema, list):
            for value in schema:
                check_schema(value)

    def create(**kwargs):
        schema = kwargs["output_config"]["format"]["schema"]
        check_schema(schema)
        properties = schema["properties"]["picks"]["items"]["properties"]
        for field in ("strength", "tradeoff"):
            assert properties[field]["anyOf"] == [
                {"type": "string", "enum": ["lav", "quiet", "door"]},
                {"type": "null"},
            ]
        return SimpleNamespace(stop_reason="end_turn", content=[
            SimpleNamespace(type="text", text='{"picks":[{"candidate":1,"strength":"lav","tradeoff":null}]}'),
        ])

    stub_provider(monkeypatch, create)
    result = client().post("/api/seat-recommendations/ai", json=BODY)
    assert result.status_code == 200
    assert result.json()["picks"][0]["index"] == 0
    assert "화장실 가까움 80점" in result.json()["picks"][0]["reason"]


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
