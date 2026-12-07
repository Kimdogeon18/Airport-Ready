# Airport Ready 백엔드 DB

중간보고서 Ⅱ-2.3.2 테이블 목록(13개)과 Ⅲ-2.2 데이터 클래스 명세서를 SQLAlchemy 모델로 옮긴 것.
담당: 이윤성 (DB 구축 및 관리)

## 가장 빠른 방법: SQL 파일 하나로 MySQL 에 넣기

`airport_ready_mysql.sql`에는 최신 Alembic 스키마, 공항 6개, 좌석 배치 40개와 좌석 11,086개가 들어 있다.
`airport_ready` 데이터베이스를 새로 만든다(이미 있으면 **지우고** 다시 만든다).

- MySQL Workbench: File > Open SQL Script 로 열고 번개(⚡) 버튼으로 실행 → 마지막 줄에 `layouts 40, seats 11086` 이 나오면 성공
- 명령창: `mysql -u root -p < airport_ready_mysql.sql`

그다음 백엔드가 쓸 계정을 만든다(비밀번호는 바꿔서):
```sql
CREATE USER 'airport'@'localhost' IDENTIFIED BY '비밀번호';
GRANT ALL PRIVILEGES ON airport_ready.* TO 'airport'@'localhost';
```
`.env` 의 `DATABASE_URL` 에 그 비밀번호를 넣으면 된다. 이 파일로 넣어도 `alembic_version` 이 들어 있어서 이후 스키마 변경은 `alembic upgrade head` 로 이어서 할 수 있다.
스키마나 좌석 데이터를 갱신한 뒤 `python scripts/export_mysql_sql.py`로 두 MySQL 파일을 다시 만든다.

참고: Windows 에서 MySQL 을 한글·공백이 들어간 폴더(예: `바탕 화면`)에 두면 서버가 경로를 못 읽어 켜지지 않는다. 영문 경로에 두거나 `mklink /J C:\Users\<나>\mysql-xxx "<한글 폴더>"` 처럼 영문 정션을 만들어 그 경로로 실행한다.
PyMySQL 로 MySQL 8 에 접속하려면 `cryptography` 패키지가 필요하다(`requirements.txt` 에 포함).

## 처음 설정 (팀원 공통, Python 으로 넣기)

백엔드 의존성 설치에는 Python 3.11 이상을 사용합니다.

```
cd backend
pip install -r requirements.txt
copy .env.example .env        # DATABASE_URL 을 자기 환경에 맞게 수정
alembic upgrade head          # 테이블 생성
python scripts/seed.py        # 초기 설치: 공항 6개 + 좌석 배치 40개(좌석 11,086개) 넣기
```

MySQL 이 없으면 `.env` 에서 `DATABASE_URL=sqlite:///./airport_ready_dev.db` 로 바꾸면 파일 하나로 바로 동작한다.

## 파일 구성

| 파일 | 내용 |
|---|---|
| `app/database.py` | DB 연결, `get_db()` (FastAPI `Depends` 용) |
| `app/models.py` | 테이블 모델과 관련 동작 (`is_valid`, `revoke`, `mark_stale` 등) |
| `alembic/versions/` | 스키마 변경 기록 (마이그레이션) |
| `schema_mysql.sql` | MySQL 용 `CREATE TABLE` 문 (참고용, Alembic 이 만든 것) |
| `scripts/seed.py` | 초기 데이터 넣기 |
| `scripts/export_mysql_sql.py` | 스키마+데이터를 `airport_ready_mysql.sql` 하나로 만들기 |
| `airport_ready_mysql.sql` | MySQL 에 바로 넣는 파일 (위 스크립트 결과) |

## 테이블

| 기능 | 테이블 | 주로 쓰는 사람 |
|---|---|---|
| 로그인 | `users`, `user_sessions` | 이윤성 |
| 항공편 | `trips` | 김도건 |
| 좌석 추천 | `seat_layouts`, `seats`, `seat_preferences`, `seat_recommendations` | 김승환 |
| 출발시간 계산 | `travel_plans` | 김승환 |
| 알림 | `notification_settings`, `notification_deliveries` | 김도건 |
| 공항 안내 | `airports`, `airport_facilities`, `airport_rules` | 김도건 |

## 규칙

- **시각은 UTC 로 저장**한다. MySQL `DATETIME` 은 시간대를 담지 않는다. 화면에 보여줄 때 `airports.timezone` 으로 현지 시각으로 바꾼다.
- **스키마는 직접 `ALTER TABLE` 하지 않는다.** `app/models.py` 를 고친 뒤 아래처럼 마이그레이션을 만들고 PR 로 올린다.
  ```
  alembic revision --autogenerate -m "무엇을 바꿨는지"
  alembic upgrade head
  ```
  다른 사람이 올린 변경은 `git pull` 후 `alembic upgrade head` 만 하면 된다.
- 좌석 데이터를 다시 만들었으면 (`crawler/build_seats.py`) `python scripts/seed.py` 를 다시 실행한다.

## 외부 API (`app/external/`)

키는 서버 환경 변수나 로컬 `backend/.env`에 설정한다. 별도 파일의 경로는 `API_ENV_FILE`로 지정할 수 있고, 기존 로컬 `backend/api.env`도 읽는다. 공항과 지도 API에는 `DATA_GO_KR_KEY_IIAC`, `DATA_GO_KR_KEY_KAC`, `KAKAO_REST_API_KEY`, `KAKAO_JAVASCRIPT_KEY`를 사용한다.

김포·김해·제주 출발편에 기종과 등록번호를 표시하려면 공공데이터포털의 전국공항 실시간 항공기 기종 및 등록번호 정보 API 활용 신청을 승인받고, `DATA_GO_KR_KEY_KAC_AIRCRAFT`에 승인된 키를 설정한다.

### 운영 서버

- Caddy에서 실제 서비스 도메인으로 HTTPS를 적용하고, 프런트엔드와 `/api/`를 같은 도메인에서 제공한다. Uvicorn은 `127.0.0.1:8000`으로 바인딩한다.
- 서버의 `FRONTEND_URL`을 운영 HTTPS 주소로 설정하고, Google과 Kakao에 동일한 운영 주소를 등록한다. HTTPS 주소를 사용하면 세션 쿠키에 Secure가 적용되고 API 문서가 비공개로 전환된다.
- 운영 설정 파일과 데이터베이스의 접근 권한은 서비스 계정으로 제한한다. OAuth 콜백의 인가 코드나 주소 검색어가 운영 접근 로그에 남지 않도록 요청 쿼리를 기록하지 않는다.
`python scripts/check_apis.py` 로 전부 한 번에 확인한다(키는 출력하지 않음).

| 모듈 · 함수 | 쓰는 기능 | 비고 |
|---|---|---|
| `iiac.departures(flight_id=, airport_code=)` / `arrivals` | 항공편 조회 (인천) | 게이트·체크인 카운터·기종(`aircraftSubtype`)·**등록번호(`aircraftRegNo`)** 포함 → 좌석 배치 연결에 사용 |
| `iiac.departure_congestion(1 or 2)` | 출국장 대기시간 (T1·T2) | 출국장별 `waitTime`(분), `waitLength`(명), 1분 주기 |
| `kac.realtime_flights(flight_id=, airport_code=, departures=, domestic=)` | 항공편 조회 (김포·김해·제주 등) | 오늘 운항, 지연·결항(`rmkKor`) |
| `kac.schedule(date, dep_airport=, domestic=)` | 정기편 시간표 | 실시간 아님 |
| `kac.process_time()` / `kac.congestion()` | 출발시간 계산 (국내선 공항 소요시간·혼잡도) | 소요시간 단위는 **초** |
| `kac.parking(airport_code)` | 공항 이용 안내 (주차장) | |
| `kakao.car_route(출발(경도,위도), 도착)` | 출발시간 계산 (이동시간) | 분·km·통행료·택시비 |
| `kakao.search_place(query)` / `search_address` | 집 주소 → 좌표 | 카카오 개발자 콘솔에서 '카카오맵' 사용 설정 필요 |

주의: 한국공항공사 API 는 `numOfRows` 100 초과 시 오류. 인천공항 운항현황은 필터 없이 부르면 약 11,000편(D-3~D+6)이라 `flight_id` 나 `airport_code` 로 줄여서 부른다. 개발계정은 API 마다 하루 호출 한도가 있다.

### 항공편 조회 실행

Python 3.12 가상환경은 처음 한 번만 만든다. 이미 `.venv`가 있으면 생성 단계를 건너뛴다.

```powershell
cd backend
if (-not (Test-Path .venv)) { py -3.12 -m venv .venv }
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if ($LASTEXITCODE -ne 0) { throw '패키지 설치 실패' }
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

별도 터미널에서 저장소의 `frontend` 폴더로 이동해 `npm.cmd run dev`를 실행한다.
Vite가 `/api` 요청을 백엔드로 전달한다. 항공편 조회에는 DB 연결이 필요 없으며, 위의 공공데이터 API 키 설정을 사용한다.

`GET /api/flights`는 `flight_number`와 한국 현지 출발일 `departure_date`(`YYYY-MM-DD`)를 받는다.
결과는 `flights` 배열이며, 확인된 경우에만 터미널·체크인 카운터·탑승구를 포함한다. 데이터가 없으면 빈 배열을 반환하고, 제공처 장애로 조회할 수 없으면 HTTP 502를 반환한다.

## 로그인과 알림

- Google 로그인은 Google Cloud의 웹 OAuth 클라이언트 ID와 승인된 JavaScript 원본이 필요하다. 개발 주소는 `http://localhost`와 `http://localhost:5173`을 사용한다.
- 로컬에서는 기존 `backend/.env`에 팀 앱의 `KAKAO_REST_API_KEY`와 `KAKAO_CLIENT_SECRET`을 설정한 뒤 백엔드를 재시작한다. `.env`가 없다면 `backend/.env.example`을 복사해 만든다. 비밀값은 팀 비밀번호 관리자 등 권한이 제한된 채널에서 공유한다. `.env`에 적힌 빈 값도 로컬 `api.env` 값보다 우선하므로 키는 한 파일에 모아 두는 편이 편하다.
- 카카오 Developers에서 **카카오 로그인**을 켜고, 사용하는 **REST API 키**에 `http://localhost:8000/api/auth/kakao/callback`을 등록한다. 브라우저에서는 `http://localhost:5173`으로 접속한다. `KOE010`은 시크릿, `KOE006`은 콜백 URI 설정을 확인한다. 테스트 앱에서 `KOE005`가 뜨면 팀원 계정을 앱 멤버에 추가한다. [카카오 로그인 설정](https://developers.kakao.com/docs/ko/kakaologin/prerequisite)
- 카카오톡 알림은 메시지 전송 동의가 있어야 하고, 이메일 알림은 SMTP 계정이 필요하다. 외부 발송 수단이 없는 경우에는 서비스 수신함에서 읽을 수 있다.
- 실행 중인 API 서버가 예약된 알림을 처리한다. 별도 확인용으로 `python scripts/run_auth_demo.py`를 실행하면 `/auth-demo`와 `/seatmap-demo`를 열 수 있다.

## 내 항공편과 좌석 배치

- `GET /api/trips`, `POST /api/trips`, `DELETE /api/trips/{id}`는 로그인한 계정의 항공편을 조회·저장·삭제한다.
- `GET /api/trips/{id}/layouts`는 좌석 배치 후보와 공통 좌석을 조회한다. `PUT /api/trips/{id}/layout`으로 후보 중 하나를 저장할 수 있다.
- `GET /api/seat-layouts`와 `GET /api/seat-layouts/{id}`에서는 좌석 배치 목록과 좌석도를 조회한다. 확인한 기체 등록번호를 반영하려면 `data/aircraft_registrations.csv`에 출처와 확인 날짜를 기록한 뒤 `python scripts/sync_aircraft_registrations.py --apply`를 실행한다. 새 배치가 있으면 먼저 아래 좌석 자료 추가 절차를 진행한다.

백엔드 테스트는 `python -m pytest tests -q`로 실행한다.

## 좌석 추천 후보 3개 (`app/ai_seats.py` + `frontend/src/seats/seatScoring.js`)

- 사람이 조건(인원·일행 배치·승객별 조건)과 점수 조건(화장실 가까이·엔진 소음 적게·빨리 내리기, 고른 순서가 중요도)을 고른다.
- `seatScoring.js` 가 조건을 지키는 조합을 모두 찾아 점수를 매긴다. 순위 가중치는 1·2·3순위 = 3:2:1,
  한 자리 점수는 가중 제곱근 평균이라 "화장실 100·소음 20"(52점)보다 "60·60"(60점)처럼 서로 양보한 중간 자리가 높다.
- Claude API 가 상위 후보(최대 12개) 중 3개를 골라 순서를 정하고 이유(무엇을 양보했는지)를 쓴다.
  `POST /api/seat-recommendations/ai`. AI 를 못 쓰면 점수 순 상위 3개. 조건을 다 지키는 조합이 없으면 기존 "양보할 조건" 대안.
- 설정: `backend/.env` 에 `ANTHROPIC_API_KEY=` (Claude Console 유료 키, 깃허브에 올리지 않는다).
  선택 `CLAUDE_MODEL=` (기본 claude-opus-5-5), `CLAUDE_EFFORT=` (low·medium·high, 기본 low: 빠르고 쌈)
- 요금은 쓴 만큼 나간다. 좌석·점수와 조건만 보내고 이름·예약 정보는 보내지 않는다.
- 끄기(AI 없이 점수 순): `aiRecommend.js` 의 `USE_AI = false`

## 좌석 데이터 (`seats.traits`, `seats.restrictions`)

`traits` 키: `cabin_class`(F 일등석·C 비즈니스·V 프리미엄·Y 일반석), `window`, `aisle`, `middle`, `zone`, `deck`(1·2층),
`extra_legroom`, `front_preferred`, `exit_row`, `bassinet`, `first_rows_of_aircraft`,
`lavatory_rows`·`lavatory_score`, `exit_door_rows`·`exit_door_score`

- **점수는 일반석(Y)·프리미엄석(V)만** 매긴다. 주 고객이 이코노미급이고, 비즈니스·일등석(C·F)은 빠른 하차·화장실·공간이 이미 보장되므로 `*_rows`·`*_score` 가 NULL 이다. 에어프레미아 와이드 프리미엄도 V 로 이코노미처럼 다룬다.
- `lavatory_rows`: 가장 가까운 화장실까지의 거리(같은 층, **이코노미급 열만 센 열 수**). 광동체는 이코노미와 비즈니스 구역 사이가 막혀 있어 **이코노미 쪽 화장실만** 센다(비즈니스·일등석 구역 앞이나 안의 화장실 제외, 두 구역 경계의 화장실은 포함). **대한항공 협동체(B737·A220·A321)만** 비즈니스 앞 화장실도 이코노미 첫 열 바로 앞으로 본다(예: A321neo 28열 → 0.5열, 100점).
- `lavatory_may_be_premium`: 위 대한항공 협동체에서 가장 가까운 화장실이 비즈니스 구역 앞에 있으면 true. 화면에 "비즈니스 전용일 수 있음" 안내를 띄운다.
- `exit_door_rows`: **하차용 문** 하나까지의 거리(같은 층, 이코노미급 열만 센 열 수). 협동체(B737·A220·A321)는 앞문(L1) 하나로 내린다. 광동체는 그 등급 구역 바로 앞의 문을 쓰되, 그 문 뒤에 아직 비즈니스·일등석 열이 있으면(문이 상위 클래스 구역 안) 이코노미 구역 안의 첫 문을 쓴다(예: 대한항공 777-300 은 L1·L2가 비즈니스 구역이라 L3, 37·38열 사이). 맨 뒷문은 쓰지 않아 뒤쪽 열은 0점이다. 에어프레미아는 프리미엄석이 L1, 일반석이 L2다.
- `*_score`: 근접 점수 0~100. 바로 옆 열(0.5열)이 100점, 한 열 멀어질 때마다 20점씩 깎여 5.5열 이상이면 0점
- 출입문 점수는 빠른 하차용이다. B737·A220·A321neo의 날개 위 비상구(`overwing_exit`)는 표시만 한다.
- `bulkhead`: 등급별 첫 열이나 화장실·갤리 같은 벽 바로 뒤 좌석(공간이 넓은 좌석). `extra_legroom`은 항공사가 공식 지정한 레그룸 좌석이라 서로 다를 수 있다(예: 대한항공 A321neo 28열은 DEF만 공식 레그룸, ABC는 장애인석·요람석).

`seat_layouts.facilities`: 화장실·갤리·출입문·요람 위치 목록 (`type`, `after_row`, `before_row`, `side` L/C/R, `deck`, `position`).
공식 좌석 배치도 이미지에서 뽑은 값이다. `seat_layouts.data_sources`: 항목별 출처(공식 설명문 / 배치도 아이콘 / 색 해석).

`restrictions` 키 (없으면 NULL): `pet_designated`, `disabled_designated`, `restricted_seat`, `exit_row_requirements`

| 항공사 | 코드 | 배치 |
|---|---|---|
| 대한항공 | KE | 28개 (전 기종) |
| 에어프레미아 | YP | B787-9 4종 (309·320·326·344석) |
| 트리니티항공 | TW | 8개 (전 기종: A330-900, B777-300ER 2종, A330-200 2종, A330-300, B737-800, B737-8) |

### 기존 DB에 좌석 자료 추가

운영 DB에는 `seed.py` 대신 아래 순서로 누락 자료만 추가한다. 두 명령은 기본 실행 시 읽기 전용으로 비교하며,
`--apply`를 붙이면 파일 기반 SQLite DB를 먼저 백업한다. 기존 좌석 ID와 여행·알림 정보는 유지한다.

```bash
cd backend
python scripts/sync_seat_catalog.py
python scripts/sync_seat_catalog.py --apply
python scripts/sync_aircraft_registrations.py
python scripts/sync_aircraft_registrations.py --apply
```

기존 배치의 좌석 목록이나 등록번호 연결이 자료와 충돌하면 중단하므로, 출처를 확인한 뒤 별도로 검토한다.
2026-12-07 기준 배치 40종, 좌석 11,086개, 시설 위치 항목 844개, 등록번호 연결 194건이다.
이번에 보완한 기체 58대의 등급별 좌석 수와 확인 출처는 `data/registration_verification_20261207.json`에 기록했다.
앞으로 기체 개조나 배치 변경이 확인되면 해당 연결 자료를 다시 검증해야 한다.
