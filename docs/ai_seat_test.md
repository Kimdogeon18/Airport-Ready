# AI(Claude) 좌석 추천 테스트 방법 (실험 브랜치)

좌석 추천의 "추천 조합 보기"를 누르면 Claude API 가 자리를 고른다. 조건 체크는 지금처럼 사람이 한다.
Claude 답은 화면이 좌석표로 다시 검사하고, 틀리거나 AI 를 못 쓰면 기존 계산으로 추천한다.

## 1. 브랜치 받기

```powershell
git fetch origin
git switch yoonsung/gemini-seat-preferences
pip install -r backend/requirements.txt
```

## 2. 키 넣기

받은 Claude API 키를 `backend/.env` 에 한 줄 추가한다 (`.env` 는 깃허브에 올라가지 않는다).

```
ANTHROPIC_API_KEY=받은키
```

## 3. 실행

루트 README 의 "웹사이트 실행"과 같다. 백엔드를 이미 켜 두었으면 키를 넣은 뒤 껐다 켠다.

## 4. 확인

1. http://localhost:5173 → 항공편 조회
2. "다음: 좌석 추천" → 인원·조건 체크 → "추천 조합 보기" (10~30초 걸릴 수 있다)
3. 결과 위에 `AI(Claude) 추천 이유 · …` 가 나오면 Claude 가 고른 것
4. `… 기본 계산으로 추천했어요.` 안내가 나오면 AI 답이 틀렸거나 못 받은 것 (안내에 이유가 나온다)

## 알려진 점

- 유료 키라 누를 때마다 요금이 나간다 (1번에 대략 수십 원). 테스트할 때만 누르기.
- 키 하나를 같이 쓰므로 한도·요금도 같이 쓴다. 이상한 답이 나오면 화면 안내 문구를 캡처해서 공유하기.
- 끄기: `frontend/src/seats/aiRecommend.js` 의 `USE_AI = false`
