# Gemini 좌석 추천 테스트 방법 (실험 브랜치)

좌석 추천의 "추천 조합 보기"를 누르면 Gemini 가 자리를 고른다. 조건 체크는 지금처럼 사람이 한다.
Gemini 답은 화면이 좌석표로 다시 검사하고, 틀리거나 Gemini 를 못 쓰면 기존 계산으로 추천한다.

## 1. 브랜치 받기

```powershell
git fetch origin
git switch yoonsung/gemini-seat-preferences
```

## 2. 키 넣기

카톡으로 받은 키를 `backend/.env` 에 한 줄 추가한다 (`.env` 는 깃허브에 올라가지 않는다).

```
GEMINI_API_KEY=받은키
```

## 3. 실행

루트 README 의 "웹사이트 실행"과 같다. 백엔드를 이미 켜 두었으면 키를 넣은 뒤 껐다 켠다.

```powershell
cd backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

## 4. 확인

1. http://localhost:5173 → 항공편 조회 (예: 대한항공 편명과 출발일)
2. "다음: 좌석 추천" → 인원·조건 체크 → "추천 조합 보기"
3. 결과 위에 `AI(Gemini) 추천 이유 · …` 가 나오면 Gemini 가 고른 것
4. `… 기본 계산으로 추천했어요.` 안내가 나오면 Gemini 답이 틀렸거나 못 받은 것 (안내에 이유가 나온다)

## 알려진 점

- 1명 추천은 잘 된다. 2명 이상은 Gemini 가 없는 자리를 고르는 경우가 많아 기본 계산으로 넘어가는 일이 잦다.
- 무료 키라 `gemini-3.8-flash` 가 붐비면 `gemini-3.5-flash-lite` 로 넘어간다. 하루·분당 호출 수 제한이 있다.
- 키 하나를 같이 쓰므로 한도도 같이 쓴다. 이상한 답이 나오면 화면 안내 문구를 캡처해서 공유하기.
- 끄기: `frontend/src/seats/aiRecommend.js` 의 `USE_GEMINI = false`
