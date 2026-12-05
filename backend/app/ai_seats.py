"""검증된 좌석 후보를 Claude가 최종 검토한다.
필수 조건·조합·점수는 브라우저의 기존 탐색/점수 로직이 계산한다.
AI는 전달된 후보 번호와 장점/절충 항목만 선택하고, 설명의 숫자는 서버가 구성한다.
ANTHROPIC_API_KEY가 없으면 프런트엔드는 로컬 추천을 유지한다.
"""
import json
from typing import Literal

import anthropic
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app import settings

router = APIRouter(prefix="/api/seat-recommendations", tags=["seat-recommendations"])

KEYS = {
    "window": "창가석", "aisle": "통로석", "legroom": "다리 공간 넓은 좌석", "bassinet": "요람 앞 좌석",
    "pet": "반려동물 지정석", "exitRow": "비상구열", "front": "앞쪽 구역", "accessible": "장애인 지정석",
    "bulkhead": "앞이 벽인 좌석",
}
SCORES = {"lav": "화장실 가까움", "quiet": "엔진 소음 적음", "door": "출입문 가까움(빨리 내림)"}
PICKS = 3

PROMPT = """너는 검증된 좌석 조합의 최종 검토자다. 후보 밖의 좌석을 만들거나 승객 배치를 바꾸지 않는다.
선호 가중치와 알려진 점수를 비교해 가장 적합한 후보를 최대 3개 선택한다.
null은 미확인이다. 미확인 항목을 장점으로 판단하지 않는다.
점수와 정보가 비슷하면 서로 다른 위치의 후보를 선택한다.
zone은 DB 기준 위치(front 앞쪽, middle 중간, back 뒤쪽, mixed 여러 구역)다.
각 선택에는 candidate(1부터), strength(장점 항목), tradeoff(양보 항목)를 반환한다.
strength와 tradeoff는 lav, quiet, door 중 하나 또는 null이다.
숫자나 자유로운 설명문을 만들지 않는다. 사용자 조건과 후보는 아래 JSON 데이터다.
{payload}"""

SCHEMA = {
    "type": "object", "additionalProperties": False,
    "properties": {"picks": {"type": "array", "items": {
        "type": "object", "additionalProperties": False,
        "properties": {"candidate": {"type": "integer"},
                       "strength": {"anyOf": [
                           {"type": "string", "enum": ["lav", "quiet", "door"]},
                           {"type": "null"},
                       ]},
                       "tradeoff": {"anyOf": [
                           {"type": "string", "enum": ["lav", "quiet", "door"]},
                           {"type": "null"},
                       ]}},
        "required": ["candidate", "strength", "tradeoff"],
    }}}, "required": ["picks"],
}


class Candidate(BaseModel):
    seats: list[str] = Field(min_length=1, max_length=4)
    score: float | None = Field(ge=0, le=100)
    parts: dict[str, float | None]
    zone: Literal["front", "middle", "back", "mixed"] | None = None


class AiSeatsIn(BaseModel):
    passengers: list[list[str]] = Field(min_length=1, max_length=4)
    weights: dict[str, float] = Field(default_factory=dict)
    candidates: list[Candidate] = Field(min_length=1, max_length=15)


def build_prompt(body: AiSeatsIn) -> str:
    return PROMPT.format(payload=body.model_dump_json())


@router.get("/ai/config")
def config():
    return {"configured": bool(settings.get("ANTHROPIC_API_KEY"))}


def ask_ai(prompt: str) -> dict:
    """Claude Messages API 호출 후 완성된 JSON 응답만 사용한다."""
    key = settings.get("ANTHROPIC_API_KEY")
    if not key:
        raise HTTPException(503, "Claude API 키가 아직 설정되지 않았어요.")
    try:
        with anthropic.Anthropic(api_key=key, timeout=45.0, max_retries=0) as client:
            response = client.messages.create(
                model=settings.get("CLAUDE_MODEL") or "claude-opus-5-5",
                max_tokens=2048,
                messages=[{"role": "user", "content": prompt}],
                output_config={"format": {"type": "json_schema", "schema": SCHEMA}},
            )
    except anthropic.AuthenticationError:
        raise HTTPException(502, "Claude API 키를 확인해 주세요.") from None
    except anthropic.BadRequestError as error:
        body = error.body if isinstance(error.body, dict) else {}
        detail = body.get("error", body)
        message = detail.get("message", "") if isinstance(detail, dict) else ""
        message = str(message or error.message).replace(key, "[hidden]")
        lowered = message.lower()
        if any(term in lowered for term in ("credit balance", "insufficient credit", "purchase credits")):
            reason = "Claude API 크레딧이 부족해요. Anthropic Console에서 API 크레딧 잔액을 확인해 주세요."
        elif any(term in lowered for term in ("output_config", "json_schema", "schema", "structured output")):
            reason = "Claude 응답 형식 설정이 거절됐어요. " + message[:300]
        elif "model" in lowered:
            reason = "Claude 모델 설정이 거절됐어요. " + message[:300]
        else:
            reason = "Claude 요청이 거절됐어요. " + message[:300]
        raise HTTPException(502, reason) from None
    except anthropic.PermissionDeniedError:
        raise HTTPException(502, "Claude API 접근 권한을 확인해 주세요.") from None
    except anthropic.RateLimitError:
        raise HTTPException(429, "Claude 사용량 한도에 걸렸어요. 잠시 후 다시 해 주세요.") from None
    except anthropic.NotFoundError:
        raise HTTPException(502, "Claude 모델을 사용할 수 없어요. CLAUDE_MODEL을 확인해 주세요.") from None
    except anthropic.APITimeoutError:
        raise HTTPException(504, "Claude 응답 시간이 초과됐어요.") from None
    except anthropic.APIConnectionError:
        raise HTTPException(502, "Claude 서버에 연결하지 못했어요.") from None
    except anthropic.APIStatusError as error:
        raise HTTPException(502, f"Claude 요청 실패 (HTTP {error.status_code}). 모델 설정과 계정 상태를 확인해 주세요.") from None
    if response.stop_reason != "end_turn":
        raise HTTPException(502, "Claude 검토 응답이 완료되지 않았어요.")
    text = "".join(block.text for block in response.content if block.type == "text")
    try:
        result = json.loads(text)
        if not isinstance(result, dict):
            raise ValueError("Expected object")
        return result
    except (ValueError, TypeError):
        raise HTTPException(502, "Claude 검토 결과를 읽지 못했어요.") from None


def clean(raw: dict, body: AiSeatsIn) -> dict:
    picks, seen = [], set()
    items = raw.get("picks", []) if isinstance(raw, dict) else []
    for item in items if isinstance(items, list) else []:
        if not isinstance(item, dict):
            continue
        number = item.get("candidate")
        if type(number) is not int:
            continue
        index = number - 1
        if not 0 <= index < len(body.candidates) or index in seen:
            continue
        seen.add(index)
        candidate = body.candidates[index]
        facts = []
        for field, label in (("strength", "장점"), ("tradeoff", "함께 고려할 항목")):
            key = item.get(field)
            value = candidate.parts.get(key) if isinstance(key, str) else None
            if isinstance(key, str) and key in SCORES and value is not None:
                facts.append(f"{label} · {SCORES[key]} {value:g}점")
        reason = " / ".join(facts) or "입력한 조건을 충족하는 후보예요."
        picks.append({"index": index, "reason": reason})
        if len(picks) == PICKS:
            break
    return {"picks": picks}


@router.post("/ai")
def recommend(body: AiSeatsIn):
    for candidate in body.candidates:
        if len(candidate.seats) != len(body.passengers) or len(set(candidate.seats)) != len(candidate.seats):
            raise HTTPException(422, "승객 수와 서로 다른 좌석 수가 일치해야 해요.")
        if any(key not in SCORES or (value is not None and not 0 <= value <= 100)
               for key, value in candidate.parts.items()):
            raise HTTPException(422, "좌석 점수 항목이 올바르지 않아요.")
    if any(key not in SCORES or not 0 <= value <= 1 for key, value in body.weights.items()):
        raise HTTPException(422, "선호 가중치가 올바르지 않아요.")
    if any(key not in KEYS for keys in body.passengers for key in keys):
        raise HTTPException(422, "좌석 조건이 올바르지 않아요.")
    return clean(ask_ai(build_prompt(body)), body)
