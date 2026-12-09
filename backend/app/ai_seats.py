"""
좌석 추천 1·2·3위에 Claude API(유료)가 추천 이유 한 줄씩 붙이는 기능 — 담당: 이윤성.

| 메서드 | 주소 | 하는 일 |
|---|---|---|
| POST | /api/seat-recommendations/ai | 코드가 고른 1·2·3위(좌석별 사실) → 순위마다 이유 한 줄 |

- 조건(인원·배치·원하는 좌석 조건·피하고 싶은 자리)은 사람이 화면에서 고른다.
- 조합 찾기와 순위는 화면 코드가 정한다 (frontend/src/seats/seatScoring.js). Claude 는 순위를 바꾸지 않는다.
- Claude 를 못 쓰면 화면은 이유 없이 순위만 보여 준다.
- 키: backend/.env 의 ANTHROPIC_API_KEY (깃허브에 올리지 않는다). 없으면 503.
- 모델: CLAUDE_MODEL (기본 claude-opus-5-5). 요청 제한 시간 45초, 출력 최대 2,048토큰.
  요금은 쓴 만큼 나간다. 좌석 정보와 조건만 보내고 이름·예약 정보는 보내지 않는다.
"""
import json

import anthropic
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app import settings

router = APIRouter(prefix="/api/seat-recommendations", tags=["seat-recommendations"])

KEYS = {
    "window": "창가석", "aisle": "통로석", "nearLavatory": "화장실 가까이(앞뒤 4~5열 안쪽)", "legroom": "다리 공간 넓은 좌석",
    "bassinet": "요람 앞 좌석", "pet": "반려동물 지정석", "exitRow": "비상구열", "front": "앞쪽 구역",
    "accessible": "장애인 지정석", "bulkhead": "앞이 벽인 좌석",
}
AVOID = {"middle": "가운데 자리", "lavatory": "화장실 바로 옆", "galley": "갤리 바로 옆", "recline": "등받이 제한",
         "baby": "아기 요람 근처", "loud": "엔진 소음이 큰 자리"}
PICKS = 3

PROMPT = """너는 항공기 좌석 추천 설명 도우미다. 아래 1·2·3위는 계산으로 이미 정한 추천이다.
순위를 바꾸거나 빼지 말고, 순위마다 이 자리를 추천하는 이유를 한국어 한 문장(40자 안팎)으로 쓴다.

[일행] {size}명. 승객별 원하는 조건: {passengers}
[피하고 싶은 자리 (이미 뺐거나 되도록 뒤로 보냄)] {avoid}

[쓰는 법]
- 그 자리만의 장점을 좌석 정보에 있는 사실로 짚는다 (예: "화장실까지 3열이고 엔진에서 멀어 조용한 통로석").
- 감수할 점이 있으면 짧게 덧붙인다 (예: "다만 둘 중 한 자리는 가운데예요").
- 다른 순위와 겹치는 말만 반복하지 말고, 앞·중간·뒤 위치나 좌석 위치 차이를 살린다.
- 점수, 순위 번호는 쓰지 않는다. 좌석 정보에 없는 사실은 지어내지 않는다. 존댓말(~예요/~해요)로 쓴다.
- candidate 는 순위 번호(1부터)다.

[추천]
{candidates}"""

SCHEMA = {
    "type": "object",
    "properties": {
        "picks": {"type": "array", "items": {
            "type": "object",
            "properties": {"candidate": {"type": "integer"}, "reason": {"type": "string"}},
            "required": ["candidate", "reason"],
            "additionalProperties": False,
        }},
    },
    "required": ["picks"],
    "additionalProperties": False,
}


class SeatDetail(BaseModel):
    seat: str = Field(max_length=5)
    position: str = Field(default="", max_length=10)
    notes: list[str] = Field(default_factory=list, max_length=10)


class Candidate(BaseModel):
    seats: list[str] = Field(min_length=1, max_length=4)
    area: str = Field(default="", max_length=10)
    details: list[SeatDetail] = Field(default_factory=list, max_length=4)


class AiSeatsIn(BaseModel):
    passengers: list[list[str]] = Field(min_length=1, max_length=4)
    avoid: list[str] = Field(default_factory=list, max_length=6)
    candidates: list[Candidate] = Field(min_length=1, max_length=PICKS)


def build_prompt(body: AiSeatsIn) -> str:
    people = "; ".join(f"승객 {i + 1}: {', '.join(KEYS[k] for k in p if k in KEYS) or '없음'}"
                       for i, p in enumerate(body.passengers))
    lines = []
    for i, c in enumerate(body.candidates, 1):
        if c.details:
            seats = "; ".join(f"승객 {j + 1} {d.seat}({d.position}" + (f", {', '.join(d.notes)}" if d.notes else "") + ")"
                              for j, d in enumerate(c.details))
        else:
            seats = ", ".join(f"승객 {j + 1} {s}" for j, s in enumerate(c.seats))
        lines.append(f"{i}. {c.area + ' 구역 | ' if c.area else ''}{seats}")
    avoid = ", ".join(AVOID[k] for k in body.avoid if k in AVOID) or "없음"
    return PROMPT.format(size=len(body.passengers), passengers=people, avoid=avoid, candidates="\n".join(lines))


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


@router.get("/ai/config")
def config():
    return {"configured": bool(settings.get("ANTHROPIC_API_KEY"))}


def clean(raw: dict, count: int) -> dict:
    """Use only known ranks; malformed or duplicate model entries are ignored."""
    picks, seen = [], set()
    items = raw.get("picks", []) if isinstance(raw, dict) else []
    for item in items if isinstance(items, list) else []:
        if not isinstance(item, dict) or type(item.get("candidate")) is not int:
            continue
        index = item["candidate"] - 1
        reason = item.get("reason")
        if not 0 <= index < count or index in seen or not isinstance(reason, str):
            continue
        seen.add(index)
        picks.append({"index": index, "reason": reason.strip()[:300]})
    return {"picks": picks[:PICKS]}


@router.post("/ai")
def recommend(body: AiSeatsIn):
    if any(key not in KEYS for keys in body.passengers for key in keys) or any(key not in AVOID for key in body.avoid):
        raise HTTPException(422, "좌석 조건이 올바르지 않아요.")
    for candidate in body.candidates:
        if len(candidate.seats) != len(body.passengers) or len(set(candidate.seats)) != len(candidate.seats):
            raise HTTPException(422, "승객 수와 서로 다른 좌석 수가 일치해야 해요.")
        if candidate.details and [detail.seat for detail in candidate.details] != candidate.seats:
            raise HTTPException(422, "좌석 정보가 추천 좌석과 일치해야 해요.")
    return clean(ask_ai(build_prompt(body)), len(body.candidates))
