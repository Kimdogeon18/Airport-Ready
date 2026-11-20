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

```
cd backend
pip install -r requirements.txt
copy .env.example .env          # DB 주소와 API 키 파일 경로를 채운다
alembic upgrade head            # 테이블 생성
python scripts/seed.py          # 공항 6개 + 좌석 배치 37개(좌석 10,096개). 또는 MySQL 에 airport_ready_mysql.sql 실행
python scripts/check_apis.py    # 외부 API 동작 확인
```

- **API 키:** 팀 공용 키가 `backend/api.env` 에 들어 있어 받으면 바로 동작한다. **이 저장소를 공개(Public)로 바꾸지 말 것** — 키가 노출된다.
- `backend/.env`(각자 DB 비밀번호)는 저장소에 올리지 않는다(`.gitignore`).

## 웹사이트 실행

저장소 루트에서 VS Code 터미널 두 개를 연다. DB를 준비한 뒤 첫 터미널에서 백엔드를 실행한다.

```powershell
cd backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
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
