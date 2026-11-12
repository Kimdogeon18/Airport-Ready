# Airport_ready
개인 맞춤형 공항 출발시간 안내 및 항공 좌석 추천 서비스

SW개발프로젝트Ⅱ (팀원: 김승환, 김도건, 이윤성)

## 폴더 구성

| 폴더 | 내용 |
|---|---|
| `backend/` | DB 모델(SQLAlchemy), Alembic 마이그레이션, 시드·MySQL SQL 파일, 외부 API 연동(`app/external/`), 로그인(`app/auth/`), 알림(`app/notify/`), 좌석맵 API(`app/seatmap.py`) — 사용법은 [backend/README.md](backend/README.md) |
| `crawler/` | 항공사 공식 좌석 배치도 → 좌석 데이터 변환 (`build_seats.py`), 뷰어 데이터 생성 |
| `data/` | 대한항공 28개·트리니티항공 8개·에어프레미아 1개 좌석 배치 원본·보정값·결과(`*_seats.json`) |
| `viewer/` | 좌석 배치 확인용 웹 뷰어 (`index.html` 을 브라우저로 열기, 서버 필요 없음) |
| `web/seatmap/` | 좌석맵 React 컴포넌트 (좌석 추천 결과 표시용, DB 좌석 데이터를 API 로 받아 그림) — [사용법](web/seatmap/README.md) |
| `web/auth/` | 구글·카카오 로그인 React 컴포넌트 (통합 시 React 앱 `src/auth/` 로 복사) — [사용법](web/auth/README.md) |

## 내 PC 에서 실행하기 (처음 한 번)

```
git pull
cd backend
pip install -r requirements.txt
```

DB 는 둘 중 하나를 고른다.

**A. 내 MySQL 을 쓰는 경우**
1. MySQL Workbench 에서 `backend/airport_ready_mysql.sql` 을 열고 ⚡ 실행 → `airport_ready` DB 에 테이블과 좌석 10,096개가 들어간다 (같은 이름 DB 가 있으면 지우고 새로 만든다)
2. `backend/.env` 파일을 만들고 (`.env.example` 복사) 내 MySQL 주소를 넣는다
   ```
   DATABASE_URL=mysql+pymysql://root:내비밀번호@127.0.0.1:3306/airport_ready?charset=utf8mb4
   ```
   (이미 `airport_ready` 가 있으면 1번 대신 `alembic upgrade head` → `python scripts/seed.py`)

**B. MySQL 없이 빠르게 (SQLite 파일 하나)**
1. `backend/.env` 에 `DATABASE_URL=sqlite:///./airport_ready_dev.db`
2. `alembic upgrade head` → `python scripts/seed.py`

## 실행해서 보기

```
cd backend
python scripts/run_auth_demo.py
```

| 주소 | 내용 |
|---|---|
| http://localhost:8000/seatmap-demo | 좌석맵 (배치 고르기, 창가·화장실·빠른 하차·엔진 조용함 강조) |
| http://localhost:8000/auth-demo | 구글·카카오 로그인, 테스트 알림 (구글 클라이언트 ID·카카오 콘솔 설정 필요) |
| http://localhost:8000/docs | 서버 API 목록 (FastAPI 자동 문서) |

- 확인: `python scripts/check_apis.py` (외부 API), `python -m pytest tests -q` (테스트)
- 누가 DB 를 바꿔 올렸으면(`alembic/versions/` 에 새 파일) `git pull` 후 `alembic upgrade head` 만 하면 된다. 좌석 데이터가 바뀌었으면 `python scripts/seed.py` 도.

## 주의

- **API 키:** 팀 공용 키가 `backend/api.env` 에 들어 있어 받으면 바로 동작한다. **이 저장소를 공개(Public)로 바꾸지 말 것** — 키가 노출된다.
- `backend/.env`(각자 DB 비밀번호, Gmail 앱 비밀번호)는 저장소에 올리지 않는다(`.gitignore`).
- 각자 PC 의 DB 는 서로 따로다. 다 같이 같은 데이터를 쓰려면 배포 때 클라우드 MySQL 하나로 모은다.
