"""
좌석 추천 후보 중 3개를 Claude API(유료)가 골라 이유를 쓰는 실험 기능 — 담당: 이윤성.

| 메서드 | 주소 | 하는 일 |
|---|---|---|
| POST | /api/seat-recommendations/ai | 조건을 지키는 후보 조합(점수 포함) → 추천 3개와 각각의 이유 |

- 조건(인원·배치·승객별 조건·점수 조건 순서)은 사람이 화면에서 고른다.
- 조건을 지키는 조합 찾기와 점수 계산은 화면 코드가 한다 (frontend/src/seats/seatScoring.js).
  점수 = 점수 조건(화장실·엔진 소음·출입문)을 순위 가중치로 섞은 값. 한쪽만 극단적인 자리보다 중간 자리가 유리하다.
- Claude 는 상위 후보 중에서 이 일행에게 맞는 3개를 골라 순서를 정하고, 왜 골랐는지(무엇을 양보했는지) 쓴다.
  Claude 를 못 쓰면 화면이 점수 순 상위 3개를 보여 준다.
- 키: backend/.env 의 ANTHROPIC_API_KEY (깃허브에 올리지 않는다). 없으면 503.
- 모델: CLAUDE_MODEL (기본 claude-opus-5-5), 생각 깊이: CLAUDE_EFFORT (기본 low — 데모용으로 빠르고 싸게).
  요금은 쓴 만큼 나간다. 좌석·점수와 조건만 보내고 이름·예약 정보는 보내지 않는다.
- 끄려면: aiRecommend.js 의 USE_AI = false, 또는 main.py 에서 이 라우터 한 줄을 뺀다.
"""
import json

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

PROMPT = """너는 항공기 좌석 추천 도우미다. 아래 후보는 모두 일행의 필수 조건을 이미 지키는 좌석 조합이다.
이 중에서 이 일행에게 가장 좋은 {picks}개를 골라 좋은 순서대로 답한다.

[일행] {size}명. 승객별 필수 조건: {passengers}
[점수 조건과 중요도] {weights}
점수는 모두 0~100, 클수록 좋다. score 는 위 중요도로 섞은 종합 점수다
(한쪽만 극단적인 자리보다 여러 항목이 고르게 괜찮은 자리가 높게 나오도록 계산되어 있다).

[고르는 기준]
- 기본은 score 가 높은 순서다. 다만 점수 차이가 작으면, 중요도가 높은 항목이 더 좋은 후보를 앞에 둔다.
- 서로 성격이 다른 후보를 섞는다 (예: 화장실 쪽에 가까운 후보, 엔진 소음이 적은 후보, 둘 사이 중간 후보).
- reason 은 한국어 한두 문장으로, 이 후보의 장점과 양보한 점을 숫자로 짚는다 (예: "화장실 80점이지만 소음은 41점").
  숫자는 후보 목록에 있는 값을 그대로만 쓰고, 종합 score 는 화면에 따로 나오므로 다시 쓰지 않는다.
- candidate 는 후보 번호(1부터)다. reason 에서는 후보 번호를 쓰지 말고 다른 후보를 말할 땐 좌석번호로 가리킨다 (예: "43A보다 조용하다").

[후보]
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


class Candidate(BaseModel):
    seats: list[str] = Field(min_length=1, max_length=4)
    score: float
    parts: dict[str, float]


class AiSeatsIn(BaseModel):
    passengers: list[list[str]] = Field(min_length=1, max_length=4)
    weights: dict[str, float] = Field(default_factory=dict)
    candidates: list[Candidate] = Field(min_length=1, max_length=15)


def build_prompt(body: AiSeatsIn) -> str:
    people = "; ".join(f"승객 {i + 1}: {', '.join(KEYS[k] for k in p if k in KEYS) or '없음'}"
                       for i, p in enumerate(body.passengers))
    weights = ", ".join(f"{SCORES[k]} {round(w * 100)}%" for k, w in body.weights.items() if k in SCORES) or "없음"
    lines = []
    for i, c in enumerate(body.candidates, 1):
        parts = ", ".join(f"{SCORES[k]} {round(v)}" for k, v in c.parts.items() if k in SCORES)
        seats = ", ".join(f"승객 {j + 1} {s}" for j, s in enumerate(c.seats))
        lines.append(f"{i}. {seats} | score {c.score} | {parts}")
    return PROMPT.format(picks=min(PICKS, len(body.candidates)), size=len(body.passengers), passengers=people,
                         weights=weights, candidates="\n".join(lines))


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
    """후보 번호를 0부터로 바꾸고, 범위 밖·중복은 버리고, 최대 3개."""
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
