# Airport_ready
개인 맞춤형 공항 출발시간 안내 및 항공 좌석 추천 서비스

SW개발프로젝트Ⅱ (팀원: 김승환, 김도건, 이윤성)

## 폴더 구성

| 폴더 | 내용 |
|---|---|
| `backend/` | DB 모델(SQLAlchemy, 13개 테이블), Alembic 마이그레이션, 시드·MySQL SQL 파일, 외부 API 연동(`app/external/`) — 사용법은 [backend/README.md](backend/README.md) |
| `crawler/` | 항공사 공식 좌석 배치도 → 좌석 데이터 변환 (`build_seats.py`), 뷰어 데이터 생성 |
| `data/` | 대한항공 28개·트리니티항공 8개·에어프레미아 1개 좌석 배치 원본·보정값·결과(`*_seats.json`) |
| `viewer/` | 좌석 배치 확인용 웹 뷰어 (`index.html` 을 브라우저로 열기) |
| `web/seatmap/` | 좌석맵 React 컴포넌트 (좌석 추천 결과 표시용, DB 좌석 데이터를 API 로 받아 그림) |
| `web/auth/` | 구글 로그인 React 컴포넌트 (통합 시 React 앱 `src/auth/` 로 복사) |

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
