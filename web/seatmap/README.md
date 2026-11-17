# 좌석맵 컴포넌트 (React)

담당: 이윤성. 좌석 배치 뷰어(`viewer/`)와 같은 좌석맵을 실제 웹 화면에서 쓰는 컴포넌트. DB 좌석 데이터를 서버 API 로 받아 그린다.
좌석 추천(김승환) 결과를 좌석맵 위에 보여 줄 때 쓴다.

| 파일 | 내용 |
|---|---|
| `SeatMap.jsx` | `<SeatMap>` 컴포넌트와 `useSeatLayout(layoutId)` 훅 |
| `SeatMap.css` | 좌석맵 스타일 (`--sm-*` 색 변수만 바꾸면 앱 디자인에 맞출 수 있음, 다크 모드 자동) |
| `SeatMapDemo.jsx` | 사용 예시: 배치 고르기 + 조건 강조(창가·화장실·빠른 하차·엔진 조용함·레그룸·요람) + 좌석 상세 |

## 쓰는 법

React 앱의 `src/seatmap/` 로 복사하고:

```jsx
import SeatMap, { useSeatLayout } from "./seatmap/SeatMap";

function SeatResult({ layoutId, recommended }) {       // recommended: ["28D", "29D", "31A"] (추천 순서)
  const { layout, loading, error } = useSeatLayout(layoutId);
  const [seat, setSeat] = useState(null);
  if (loading) return <p>좌석 배치를 불러오는 중…</p>;
  if (error) return <p>{error.message}</p>;
  return <SeatMap layout={layout} recommended={recommended} selected={seat} onSelect={(no) => setSeat(no)} />;
}
```

| prop | 내용 |
|---|---|
| `layout` | `GET /api/seat-layouts/{id}` 응답 그대로 |
| `recommended` | 추천 좌석 번호 배열. 초록색 + 순위 배지, 나머지 좌석은 흐리게 |
| `highlight` | `(seat, 좌석번호) => boolean`. 맞는 좌석 노란색 (예: `s => s.traits.window`) |
| `selected`, `onSelect` | 선택한 좌석 표시 / 좌석 눌렀을 때 `(좌석번호, seat)` |
| `showLegend`, `autoDark` | 범례 표시, 다크 모드 자동 (기본 둘 다 true) |

좌석 특성(`seat.traits`): `cabin_class`, `window`, `aisle`, `middle`, `extra_legroom`, `bulkhead`, `exit_row`, `bassinet`,
`lavatory_score`, `exit_door_score`, `engine_quiet_score`(0~100, 일반석·프리미엄석만) 등 — 자세한 건 backend/README.md "좌석 데이터".

## 서버 API (`backend/app/seatmap.py`, 로그인 불필요)

- `GET /api/seat-layouts?airline=KE&aircraft=B787-9` — 배치 목록 (`layout_id`, `display_name`, `seat_count`)
- `GET /api/seat-layouts/{layout_id}` — 열 구조(`rows`), 시설(`facilities`), 좌석(`seats`)
- 통합 main.py: `from app.seatmap import router as seatmap_router` → `app.include_router(seatmap_router)`

## 빌드 없이 확인

`cd backend` → `python scripts/run_auth_demo.py` → http://localhost:8000/seatmap-demo (React 를 브라우저에서 바로 변환해서 보여 줌)
