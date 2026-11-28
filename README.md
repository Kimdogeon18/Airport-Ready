# Airport_ready
개인 맞춤형 공항 출발시간 안내 및 항공 좌석 추천 서비스

SW개발프로젝트Ⅱ (팀원: 김승환, 김도건, 이윤성)

## 폴더 구성

| 폴더 | 내용 |
|---|---|
| `frontend/src/` | React 화면과 내비게이션. `departure/`, `airport/`, `seats/`에 각 기능에서 쓰는 UI와 로직을 둔다. |
| `backend/app/` | FastAPI 서버. `api/`에서 항공편·출발시간·공항 안내 요청을 처리하고 `external/`에서 외부 API를 호출한다. 로그인과 알림은 `auth/`, `notify/`에 있다. |
| `backend/alembic/` · `backend/scripts/` | DB 변경 이력과 초기 데이터 입력 도구. [백엔드 사용법](backend/README.md) |
| `crawler/` · `data/` | 공식 좌석 배치도 원본과 보정값을 JSON으로 변환한다. `build_seats.py`는 좌석을 구성하고 `seat_facilities.py`는 시설과 거리 정보를 계산한다. |
| `viewer/` | 별도 좌석도 데모. 추천 알고리즘 `party.js`와 좌석 특성 해석 `seatTraits.js`는 웹 서비스에서도 사용한다. |

## 빠른 시작 (백엔드·DB)

Windows에서는 Python 3.12로 프로젝트 가상환경을 만들고 최초 한 번 설치한다.

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if ($LASTEXITCODE -ne 0) { throw '패키지 설치 실패' }
if (-not (Test-Path .env)) { Copy-Item .env.example .env }  # DB 주소와 API 키 파일 경로 설정
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe scripts/seed.py
.\.venv\Scripts\python.exe scripts/check_apis.py
```

- 로컬 API 키는 `backend/.env`에 설정하거나 `API_ENV_FILE`로 별도 파일을 지정한다. 이전부터 사용하던 로컬 `backend/api.env`도 자동으로 읽는다. 키와 DB 비밀번호는 저장소에 올리지 않는다.

## 웹사이트 실행

저장소 루트에서 VS Code 터미널 두 개를 연다. DB를 준비한 뒤 첫 터미널에서 백엔드를 실행한다.

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

두 번째 터미널에서 프론트를 실행하고 [개발 사이트](http://localhost:5173/)를 연다. Vite가 `/api` 요청을 백엔드로 전달한다.

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

별도 좌석도 데모는 저장소 루트에서 아래 명령을 실행한 뒤 [좌석도 데모](http://127.0.0.1:8011/)에서 확인한다.

```powershell
python -m http.server 8011 --bind 127.0.0.1 --directory viewer
```

## 시연 전 확인

- 항공편을 조회하고 로그인해 저장한다. 내 계정에서 내 항공편을 다시 열고 출발·도착 공항이 같은지 확인한다.
- 출발시간을 계산해 여행 알림 화면에서 시각이 표시되는지 본다. 출발지나 이동 시간을 바꾼 뒤 다시 알림으로 이동하면 새로 계산해야 예약할 수 있다.
- 출발시간 계산 결과에서 체크인 기준과 혼잡도 집계 시각을 확인한다. 혼잡도 자료가 없으면 기본 추정 시간을 표시한다.
- 알림 예약 뒤 백엔드를 켜 두고 받은 알림의 전송 결과를 확인한다. 백엔드는 1분마다 발송할 알림을 확인한다. 카카오톡과 이메일은 실제 기기나 메일함에서도 확인한다.
