"""
좌석 추천 1·2·3위에 Claude API(유료)가 추천 이유 한 줄씩 붙이는 기능 — 담당: 이윤성.

| 메서드 | 주소 | 하는 일 |
|---|---|---|
| POST | /api/seat-recommendations/ai | 코드가 고른 1·2·3위(좌석별 사실) → 순위마다 이유 한 줄 |

- 조건(인원·배치·원하는 좌석 조건·피하고 싶은 자리)은 사람이 화면에서 고른다.
- 조합 찾기와 순위는 화면 코드가 정한다 (frontend/src/seats/seatScoring.js). Claude 는 순위를 바꾸지 않는다.
- Claude 를 못 쓰면 화면은 이유 없이 순위만 보여 준다.
- 키: backend/.env 의 ANTHROPIC_API_KEY (깃허브에 올리지 않는다). 없으면 503.
- 모델: CLAUDE_MODEL (기본 claude-opus-5-5), 생각 깊이: CLAUDE_EFFORT (기본 low — 빠르고 싸게).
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
    """Claude API 호출 → JSON dict. 테스트에서는 이 함수를 바꿔 끼운다."""
    key = settings.get("ANTHROPIC_API_KEY")
    if not key:
        raise HTTPException(503, "AI 추천이 아직 설정되지 않았어요.")
    client = anthropic.Anthropic(api_key=key, timeout=60.0, max_retries=2)  # 순간 네트워크 오류는 다시 시도
    try:
        r = client.beta.messages.create(
            model=settings.get("CLAUDE_MODEL", "claude-opus-5-5"),
            max_tokens=16000,
            messages=[{"role": "user", "content": prompt}],
            output_config={"effort": settings.get("CLAUDE_EFFORT", "low"),
                           "format": {"type": "json_schema", "schema": SCHEMA}},
            # 안전 분류기가 거절하면 서버가 다른 모델로 다시 시도한다
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        )
    except anthropic.AuthenticationError:
        raise HTTPException(502, "AI 키가 올바르지 않아요.") from None
    except anthropic.RateLimitError:
        raise HTTPException(429, "AI 사용량 한도에 걸렸어요. 잠시 후 다시 해 주세요.") from None
    except anthropic.BadRequestError as e:
        msg = "AI 계정의 크레딧이 부족해요." if "credit" in str(e).lower() else "AI 요청 형식 오류."
        raise HTTPException(502, msg) from None
    except anthropic.APIStatusError as e:
        raise HTTPException(502, f"AI 응답 오류({e.status_code}).") from None
    except anthropic.APIConnectionError:
        raise HTTPException(502, "AI 서버에 연결하지 못했어요.") from None
    if r.stop_reason == "refusal":
        raise HTTPException(502, "AI가 이 요청에 답하지 않았어요.")
    text = next((b.text for b in r.content if b.type == "text"), "")
    try:
        return json.loads(text)
    except ValueError:
        raise HTTPException(502, "AI 답을 읽지 못했어요.") from None


def clean(raw: dict, count: int) -> dict:
    """순위 번호를 0부터로 바꾸고, 범위 밖·중복은 버린다."""
    picks, seen = [], set()
    for p in raw.get("picks") if isinstance(raw.get("picks"), list) else []:
        if not isinstance(p, dict):
            continue
        try:
            index = int(p.get("candidate")) - 1
        except (TypeError, ValueError):
            continue
        if 0 <= index < count and index not in seen:
            seen.add(index)
            picks.append({"index": index, "reason": str(p.get("reason") or "")[:300]})
    return {"picks": picks[:PICKS]}


@router.post("/ai")
def recommend(body: AiSeatsIn):
    return clean(ask_ai(build_prompt(body)), len(body.candidates))
