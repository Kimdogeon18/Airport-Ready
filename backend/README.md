# Airport Ready 백엔드 DB

중간보고서 Ⅱ-2.3.2 테이블 목록(13개)과 Ⅲ-2.2 데이터 클래스 명세서를 SQLAlchemy 모델로 옮긴 것.
그 뒤로 `kakao_tokens`(카카오 로그인)·`aircraft_registrations`(등록번호 → 좌석 배치)를 더해 지금은 15개다.
담당: 이윤성 (DB 구축 및 관리)

## 가장 빠른 방법: SQL 파일 하나로 MySQL 에 넣기

`airport_ready_mysql.sql` 하나에 테이블 15개 + 공항 6개 + 좌석 배치 37개 + 좌석 10,096개가 다 들어 있다.
`airport_ready` 데이터베이스를 새로 만든다(이미 있으면 **지우고** 다시 만든다).

- MySQL Workbench: File > Open SQL Script 로 열고 번개(⚡) 버튼으로 실행 → 마지막 줄에 `layouts 37, seats 10096` 이 나오면 성공
- 명령창: `mysql -u root -p < airport_ready_mysql.sql`

그다음 백엔드가 쓸 계정을 만든다(비밀번호는 바꿔서):
```sql
CREATE USER 'airport'@'localhost' IDENTIFIED BY '비밀번호';
GRANT ALL PRIVILEGES ON airport_ready.* TO 'airport'@'localhost';
```
`.env` 의 `DATABASE_URL` 에 그 비밀번호를 넣으면 된다. 이 파일로 넣어도 `alembic_version` 이 들어 있어서 이후 스키마 변경은 `alembic upgrade head` 로 이어서 할 수 있다.
좌석 데이터를 다시 만들었으면 `python scripts/export_mysql_sql.py` 로 SQL 파일을 다시 만든다.

참고: Windows 에서 MySQL 을 한글·공백이 들어간 폴더(예: `바탕 화면`)에 두면 서버가 경로를 못 읽어 켜지지 않는다. 영문 경로에 두거나 `mklink /J C:\Users\<나>\mysql-xxx "<한글 폴더>"` 처럼 영문 정션을 만들어 그 경로로 실행한다.
PyMySQL 로 MySQL 8 에 접속하려면 `cryptography` 패키지가 필요하다(`requirements.txt` 에 포함).

## 처음 설정 (팀원 공통, Python 으로 넣기)

```
cd backend
pip install -r requirements.txt
copy .env.example .env        # DATABASE_URL 을 자기 환경에 맞게 수정
alembic upgrade head          # 테이블 생성
python scripts/seed.py        # 공항 6개 + 좌석 배치 37개(좌석 10,096개) 넣기
```

MySQL 이 없으면 `.env` 에서 `DATABASE_URL=sqlite:///./airport_ready_dev.db` 로 바꾸면 파일 하나로 바로 동작한다.

## 파일 구성

| 파일 | 내용 |
|---|---|
| `app/database.py` | DB 연결, `get_db()` (FastAPI `Depends` 용) |
| `app/models.py` | 15개 테이블 모델 + 클래스 명세서의 메서드 (`is_valid`, `revoke`, `mark_stale` 등) |
| `alembic/versions/` | 스키마 변경 기록 (마이그레이션) |
| `schema_mysql.sql` | MySQL 용 `CREATE TABLE` 문 (참고용, Alembic 이 만든 것) |
| `scripts/seed.py` | 초기 데이터 넣기 |
| `scripts/export_mysql_sql.py` | 스키마+데이터를 `airport_ready_mysql.sql` 하나로 만들기 |
| `airport_ready_mysql.sql` | MySQL 에 바로 넣는 파일 (위 스크립트 결과) |

## 테이블

| 기능 | 테이블 | 주로 쓰는 사람 |
|---|---|---|
| 로그인 | `users`, `user_sessions`, `kakao_tokens` | 이윤성 |
| 항공편 | `trips` | 김도건 |
| 좌석 추천 | `seat_layouts`, `seats`, `seat_preferences`, `seat_recommendations` | 김승환 |
| 출발시간 계산 | `travel_plans` | 김승환 |
| 알림 | `notification_settings`, `notification_deliveries` | 이윤성 |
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

키는 팀 공용 `backend/api.env`(저장소에 포함, 저장소 공개 금지)에서 자동으로 읽는다. 다른 파일을 쓰려면 `.env` 의 `API_ENV_FILE` 에 경로를 적는다. 항목: `DATA_GO_KR_KEY_IIAC`, `DATA_GO_KR_KEY_KAC`, `KAKAO_REST_API_KEY`, `KAKAO_JAVASCRIPT_KEY` 로 넣는다.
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

```powershell
cd backend
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

별도 터미널에서 저장소의 `frontend` 폴더로 이동해 `npm.cmd run dev`를 실행한다.
Vite가 `/api` 요청을 백엔드로 전달한다. 항공편 조회에는 DB 연결이 필요 없으며, 위의 공공데이터 API 키 설정을 사용한다.

`GET /api/flights`는 `flight_number`와 한국 현지 출발일 `departure_date`(`YYYY-MM-DD`)를 받는다.
결과는 `flights` 배열이며, 확인된 경우에만 터미널·체크인 카운터·탑승구를 포함한다. 데이터가 없으면 빈 배열을 반환하고, 제공처 장애로 조회할 수 없으면 HTTP 502를 반환한다.

## 로그인 (`app/auth/`) — 구글 · 카카오

| 로그인 방식 | 흐름 | 알림 받는 곳 |
|---|---|---|
| 구글 | Google Identity Services ID 토큰 → `POST /api/auth/google` 에서 확인 → `users.google_sub` | Gmail (구글이 확인한 이메일) |
| 카카오 | `GET /api/auth/kakao/login` → 카카오 로그인 → `/api/auth/kakao/callback` → `users.kakao_id`, 토큰은 `kakao_tokens` | 카카오톡 '나에게 보내기' (로그인 때 `talk_message` 동의) |

로그인 상태는 HttpOnly 쿠키 `ar_session`(14일), DB 에는 세션 해시만(`user_sessions`). `users.auth_provider` 로 로그인 방식과 알림 수단을 정한다.

| API | 하는 일 |
|---|---|
| `POST /api/auth/google` `{"credential": "..."}` | 구글 로그인 |
| `GET /api/auth/kakao/login?next=/경로` | 카카오 로그인 시작 (끝나면 `FRONTEND_URL`+경로로 돌아감) |
| `GET /api/auth/me` | 로그인한 사용자 (`auth_provider`, `notify_channel` 포함, 안 했으면 401) |
| `POST /api/auth/logout` | 로그아웃 |
| `GET /api/auth/config` | 화면용 구글 클라이언트 ID, 카카오 로그인 가능 여부 |

- 통합 main.py: `app.include_router(auth_router)` (`from app.auth import router as auth_router`)
- 다른 기능 API: `user: User = Depends(current_user)` (로그인 필수) / `Depends(optional_user)` (선택)
- 설정(`backend/api.env`): `GOOGLE_CLIENT_ID`, `KAKAO_REST_API_KEY`, `KAKAO_REDIRECT_URI`, (선택) `KAKAO_CLIENT_SECRET`, `FRONTEND_URL`
- 카카오 개발자 콘솔: 카카오 로그인 ON · Redirect URI 등록 · 동의항목 '닉네임', '카카오톡 메시지 전송' · 플랫폼 > Web 에 화면 도메인 등록
- 같은 사람이 구글·카카오로 각각 로그인하면 계정이 2개가 된다(이메일로 자동 병합하지 않음)

## 출발·체크인 알림 (`app/notify/`)

| API | 하는 일 |
|---|---|
| `POST /api/notifications` `{trip_id, notification_type, lead_minutes?, scheduled_at?, receive_consent: true}` | 알림 신청 |
| `GET /api/notifications?trip_id=` · `PATCH /{id}` · `DELETE /{id}` | 조회 · 변경 · 해제 |
| `POST /api/notifications/test` | 지금 나에게 테스트 알림 (Gmail 또는 카카오톡) |

- 종류: `checkin`(온라인 체크인 시작, KE 48시간·YP/TW 24시간 전 — `messages.CHECKIN_OPEN_HOURS`), `departure`(`travel_plans.recommended_leave_at`), `seat_reminder`(출발 24시간 전), `flight_change`(항공편 조회 기능이 변경을 발견하면 `dispatcher.notify_flight_change(db, trip, {"게이트": "23 → 41"})` 호출)
- 알림 시각 = 기준 시각 − `lead_minutes`. 이미 지난 시각은 신청 거절. 남의 여행은 404.
- 발송: `python scripts/send_due_notifications.py` (한 번, 크론용) / `--loop` (1분마다). 같은 알림은 한 번만(`notification_deliveries` 유일 키), 예정보다 2시간 넘게 늦으면 보내지 않고 만료. 결과는 sent·failed·unknown 으로 저장.
- Gmail 보내는 계정: 각자 `backend/.env` 에 `MAIL_USERNAME`, `MAIL_PASSWORD`(앱 비밀번호) — 저장소에 올리지 않는다.
- 배포(Render) 주의: 무료 웹 서버는 잠들므로 알림은 Render Cron Job(또는 외부 크론)으로 `send_due_notifications.py` 를 1~5분마다 돌린다.
- 한 번에 확인: `python scripts/run_auth_demo.py` → http://localhost:8000/auth-demo (구글·카카오 로그인, 테스트 알림 버튼)
- 테스트: `python -m pytest tests -q` (32개, 외부 서버 없이)

## 내 항공편 저장 (`app/trips.py`)

- `POST /api/trips` — 항공편 조회 결과를 내 계정에 저장 (같은 편명·출발일이면 갱신). 출발 시각(현지)은 출발 공항 시간대로 UTC 로 바꿔 `trips.departure_at` 에 저장
- `GET /api/trips` · `DELETE /api/trips/{id}` — 내 항공편 목록 · 삭제(걸린 알림도 삭제)
- 좌석 배치 정하기 (`app/layouts.py`): 같은 기종에도 배치가 여러 개일 수 있다 (대한항공 777-300ER 277·291·328석 등).
  1) 기체 등록번호(`trips.aircraft_registration`, 인천공항 aircraftRegNo)가 `aircraft_registrations` 에 있으면 확정
  2) 기종 코드(77W·789 등)에 맞는 배치가 하나뿐이면 확정 3) 여러 개면 후보만 주고 `trips.layout_id` 는 비워 둔다
- `GET /api/trips/{id}/layouts` — 후보 목록 + `common_seats`(모든 후보에 있는 좌석번호, 배치를 모를 때 추천 범위)
- `PUT /api/trips/{id}/layout` `{layout_id}` — 후보 중 하나로 정하기 (저장 화면에서 좌석 수를 보고 고른다)
- 등록번호 표: `../data/aircraft_registrations.csv` (registration, airline_code, aircraft_type, layout_version, source, verified_on)
  에 확인한 기체를 한 줄씩 넣고 `python scripts/seed.py`. 지금은 비어 있어서 배치가 여러 개인 기종은 후보로 처리된다
- 알림은 저장한 항공편에 건다. 받은 알림 목록: `GET /api/notifications/deliveries`
- 화면: 항공편 조회 결과의 "내 항공편으로 저장" → 여행 알림 설정(#alerts) → 받은 알림(#inbox)

## 좌석맵 API (`app/seatmap.py`)

- `GET /api/seat-layouts?airline=&aircraft=` — 배치 목록, `GET /api/seat-layouts/{id}` — 좌석맵 그리기용 전부(열 구조·시설·좌석 특성)
- `seat_layouts.cabin_rows`(열 구조), `display_name`, `engine_position` 칸을 추가함 (Alembic 12cc3c61cd14) → `alembic upgrade head` 후 `python scripts/seed.py`
- 화면 컴포넌트는 [web/seatmap/](../web/seatmap/README.md). 확인: `python scripts/run_auth_demo.py` → http://localhost:8000/seatmap-demo

## 좌석 데이터 (`seats.traits`, `seats.restrictions`)

`traits` 키: `cabin_class`(F 일등석·C 비즈니스·V 프리미엄·Y 일반석), `window`, `aisle`, `middle`, `zone`, `deck`(1·2층),
`extra_legroom`, `front_preferred`, `exit_row`, `bassinet`, `first_rows_of_aircraft`,
`lavatory_rows`·`lavatory_score`, `exit_door_rows`·`exit_door_score`

- **점수는 일반석(Y)·프리미엄석(V)만** 매긴다. 주 고객이 이코노미급이고, 비즈니스·일등석(C·F)은 빠른 하차·화장실·공간이 이미 보장되므로 `*_rows`·`*_score` 가 NULL 이다. 에어프레미아 와이드 프리미엄도 V 로 이코노미처럼 다룬다.
- `lavatory_rows`: 가장 가까운 화장실까지의 거리(같은 층, **이코노미급 열만 센 열 수**). 광동체는 이코노미와 비즈니스 구역 사이가 막혀 있어 **이코노미 쪽 화장실만** 센다(비즈니스·일등석 구역 앞이나 안의 화장실 제외, 두 구역 경계의 화장실은 포함). **대한항공 협동체(B737·A220·A321)만** 비즈니스 앞 화장실도 이코노미 첫 열 바로 앞으로 본다(예: A321neo 28열 → 0.5열, 100점).
- `lavatory_may_be_premium`: 위 대한항공 협동체에서 가장 가까운 화장실이 비즈니스 구역 앞에 있으면 true. 화면에 "비즈니스 전용일 수 있음" 안내를 띄운다.
- `engine_quiet_score`: 엔진 소음 조용함 점수 0~100 (일반석·프리미엄석만). 엔진보다 8열 이상 앞 100점, 엔진 옆 15점, 엔진 뒤쪽 35~50점. 2층(747·A380 윗층)은 90점.
- `engine_rows`: 엔진(날개) 위치와의 거리(열, 음수 = 엔진보다 앞). 엔진 위치는 기종별로 문·날개 위 비상구 위치로 근사(±2열 오차 가능). 배치별 위치는 `seat_layouts` 데이터의 `engine_position`.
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
| 에어프레미아 | YP | B787-9 (309석) |
| 트리니티항공 | TW | 8개 (전 기종: A330-900, B777-300ER 2종, A330-200 2종, A330-300, B737-800, B737-8) |
