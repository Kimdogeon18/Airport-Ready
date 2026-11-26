"""
좌석 추천 계산을 Gemini 에 맡기는 실험 기능 (무료 등급) — 담당: 이윤성.

| 메서드 | 주소 | 하는 일 |
|---|---|---|
| POST | /api/seat-recommendations/ai | 화면에서 고른 조건 + 좌석표 → 승객별 좌석과 이유 |

- 조건(인원·배치·승객별 조건·우선순위)은 사람이 화면에서 고른다. Gemini 는 좌석표에서 자리만 고른다.
- 답은 화면(frontend/src/seats/aiRecommend.js)이 좌석표와 대조해 다시 검사한다. 틀리면 기존 계산으로 추천한다.
- 키: backend/.env 의 GEMINI_API_KEY (깃허브에 올리지 않는다). 없으면 503 → 화면은 기존 계산을 쓴다.
- 모델: GEMINI_MODEL (쉼표로 여러 개, 기본 gemini-3.8-flash,gemini-3.5-flash-lite — 앞 모델이 붐비면 다음 모델). 무료 등급은 호출 수 제한이 있고 보낸 내용을 구글이 개선에 쓸 수 있다.
  좌석표와 조건만 보내고 이름·예약 정보는 보내지 않는다.
- 끄려면: aiRecommend.js 의 USE_GEMINI = false, 또는 main.py 에서 이 라우터 한 줄을 뺀다.
"""
import json
import re

import requests
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app import settings

router = APIRouter(prefix="/api/seat-recommendations", tags=["seat-recommendations"])

KEYS = {"window", "aisle", "legroom", "bassinet", "pet", "exitRow", "front", "accessible", "bulkhead"}

PROMPT = """너는 항공기 좌석 추천 계산기다. 아래 좌석표에서 일행 {size}명의 좌석을 골라 JSON 으로만 답한다.

[좌석표 읽는 법]
한 줄이 한 열이다: "열번호: 묶음 | 묶음 | 묶음" (2층 기종은 앞에 "2층"). 좌석번호는 열번호+글자다 (예: 28열의 A → 28A). | 는 통로, 같은 묶음 안에서 이웃한 글자는 나란히 붙은 자리다.
"." 은 좌석이 없거나 이 일행이 앉을 수 없는 칸이다. 자리 뒤 괄호는 특성이다:
W 창가, A 통로, M 가운데, L 다리 공간 넓음, F 앞쪽 구역, K 앞이 벽, B 요람 가능, E 비상구열,
P 반려동물 지정석, H 장애인 지정석,
lav=화장실 가까움 점수, door=내리는 문 가까움 점수, quiet=엔진 소음이 적은 정도 (모두 0~100, 클수록 좋음).

[반드시 지킬 조건]
- 일행 배치: {pattern} (숫자 하나가 나란히 붙어 앉는 묶음의 인원. 예: [2,1] 은 둘이 붙고 한 명은 따로).
  서로 다른 묶음끼리는 같은 묶음 안에서 붙어 있으면 안 된다.
- {same_row}
- {same_deck}
- 승객별 조건 (그 승객 자리에 해당 특성이 꼭 있어야 한다): {passengers}
- P·H 자리, 그리고 E 자리 중 비상구 조건이 붙은 자리는 그 조건을 요청한 승객에게만 준다.
- 좌석표에 있는 자리만, 한 자리에 한 명만.

[고르는 기준]
조건을 지키는 조합 중에서 우선순위 {priorities} 를 먼저 생각하고, 그다음 quiet·lav·door 점수가 높은 쪽을 고른다.
assignments 의 passenger 는 1부터 센 승객 번호, seat 는 좌석번호(예: 28A)다.
reason 에는 왜 이 자리를 골랐는지 한국어 두 문장 이내로 쓴다.
조건을 모두 지키는 조합이 없으면 assignments 를 빈 배열로 두고 reason 에 이유를 쓴다.

[좌석표]
{seats}"""

SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "assignments": {"type": "ARRAY", "items": {
            "type": "OBJECT",
            "properties": {"passenger": {"type": "INTEGER"}, "seat": {"type": "STRING"}},
            "required": ["passenger", "seat"],
        }},
        "reason": {"type": "STRING"},
    },
    "required": ["assignments", "reason"],
}


class AiSeatsIn(BaseModel):
    pattern: list[int] = Field(min_length=1, max_length=4)
    same_row: bool = False
    same_deck: bool = True
    passengers: list[list[str]] = Field(min_length=1, max_length=4)
    priorities: list[str] = Field(default_factory=list, max_length=9)
    seats: str = Field(min_length=1, max_length=40000)


def build_prompt(body: AiSeatsIn) -> str:
    def keys(items):
        return [k for k in items if k in KEYS]
    people = "; ".join(f"승객 {i + 1}: {', '.join(keys(p)) or '없음'}" for i, p in enumerate(body.passengers))
    return PROMPT.format(
        size=len(body.passengers), pattern=body.pattern, passengers=people,
        priorities=keys(body.priorities) or "없음",
        same_row="모두 같은 열에 앉는다." if body.same_row else "같은 열이 아니어도 된다.",
        same_deck="모두 같은 층에 앉는다." if body.same_deck else "층이 달라도 된다.",
        seats=body.seats,
    )


def ask_gemini(prompt: str) -> dict:
    """Gemini REST API 호출 → JSON dict. 테스트에서는 이 함수를 바꿔 끼운다."""
    key = settings.get("GEMINI_API_KEY")
    if not key:
        raise HTTPException(503, "AI 추천이 아직 설정되지 않았어요.")
    # 앞 모델이 붐비거나(503) 없거나(404) 응답이 늦으면 다음 모델로 (무료 등급은 큰 모델이 자주 붐빈다)
    models = [m.strip() for m in settings.get("GEMINI_MODEL", "gemini-3.8-flash,gemini-3.5-flash-lite").split(",") if m.strip()]
    r = None
    for model in models:
        try:
            r = requests.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                headers={"x-goog-api-key": key},
                json={"contents": [{"parts": [{"text": prompt}]}],
                      "generationConfig": {"responseMimeType": "application/json", "responseSchema": SCHEMA,
                                           "temperature": 0}},
                timeout=30,
            )
        except requests.RequestException:
            r = None
            continue
        if r.status_code not in (404, 500, 503):
            break
    if r is None:
        raise HTTPException(502, "AI 서버에 연결하지 못했어요.")
    if r.status_code == 429:
        raise HTTPException(429, "AI 무료 사용량을 다 썼어요.")
    if r.status_code == 402:  # 키가 결제(선불 크레딧) 프로젝트에 묶여 있고 크레딧이 없을 때
        raise HTTPException(502, "AI 키의 결제 크레딧이 없어요. 무료 등급 프로젝트의 키를 쓰세요.")
    if not r.ok:
        raise HTTPException(502, f"AI 응답 오류({r.status_code}).")
    try:
        return json.loads(r.json()["candidates"][0]["content"]["parts"][0]["text"])
    except (KeyError, IndexError, ValueError):
        raise HTTPException(502, "AI 답을 읽지 못했어요.") from None


def clean(raw: dict, size: int) -> dict:
    """모양만 맞춘다 (승객 번호 범위·좌석 문자열). 좌석이 조건에 맞는지는 화면이 좌석표로 검사한다."""
    items = raw.get("assignments") if isinstance(raw.get("assignments"), list) else []
    seats = {}
    for a in items:
        if not isinstance(a, dict):
            continue
        try:
            person = int(a.get("passenger"))
        except (TypeError, ValueError):
            continue
        found = re.findall(r"\d+[A-Z]", str(a.get("seat") or "").upper())  # "1-28J" 같은 답도 28J 로
        seat = found[-1] if found else ""
        if seat and 1 <= person <= size:
            seats[person - 1] = seat
    reason = raw.get("reason") if isinstance(raw.get("reason"), str) else ""
    return {"seats": [seats.get(i) for i in range(size)], "reason": reason[:300]}


@router.post("/ai")
def recommend(body: AiSeatsIn):
    return clean(ask_gemini(build_prompt(body)), len(body.passengers))
