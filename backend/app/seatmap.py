"""
좌석맵 API (담당: 이윤성). 로그인 없이 쓴다. 화면의 SeatMap 컴포넌트(web/seatmap)가 이 응답을 그대로 그린다.

| 메서드 | 주소 | 하는 일 |
|---|---|---|
| GET | /api/seat-layouts?airline=KE&aircraft=B787-9 | 좌석 배치 목록 (항공사·기종으로 거르기) |
| GET | /api/seat-layouts/{layout_id} | 좌석맵 그리기에 필요한 전부: 열 구조, 시설(화장실·출입문 등), 좌석별 특성·점수 |

좌석 추천(김승환)은 이 응답의 seats[좌석번호].traits 로 점수를 매기고, 화면에서
<SeatMap layout={응답} recommended={["28D", "29D"]} /> 처럼 추천 좌석만 넘기면 된다.
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Seat, SeatLayout

router = APIRouter(prefix="/api/seat-layouts", tags=["seat-map"])
AIRLINES = {"KE": "대한항공", "YP": "에어프레미아", "TW": "트리니티항공"}


@router.get("")
def list_layouts(airline: str | None = None, aircraft: str | None = None, db: Session = Depends(get_db)):
    q = (select(SeatLayout, func.count(Seat.seat_id)).join(Seat, isouter=True)
         .group_by(SeatLayout.layout_id).order_by(SeatLayout.airline_code, SeatLayout.layout_id))
    if airline:
        q = q.where(SeatLayout.airline_code == airline.upper())
    if aircraft:
        q = q.where(SeatLayout.aircraft_type == aircraft)
    return [{"layout_id": l.layout_id, "airline_code": l.airline_code, "airline_name": AIRLINES.get(l.airline_code),
             "aircraft_type": l.aircraft_type, "layout_version": l.layout_version,
             "display_name": l.display_name, "seat_count": n} for l, n in db.execute(q)]


@router.get("/{layout_id}")
def get_layout(layout_id: int, db: Session = Depends(get_db)):
    l = db.get(SeatLayout, layout_id)
    if l is None:
        raise HTTPException(404, "좌석 배치를 찾을 수 없어요")
    facilities = [{k: f.get(k) for k in ("type", "after_row", "before_row", "side", "deck")} for f in (l.facilities or [])]
    return {
        "layout_id": l.layout_id, "airline_code": l.airline_code, "airline_name": AIRLINES.get(l.airline_code),
        "aircraft_type": l.aircraft_type, "layout_version": l.layout_version, "display_name": l.display_name,
        "source_reference": l.source_reference, "data_sources": l.data_sources,
        "engine_position": l.engine_position,
        "rows": l.cabin_rows or [],          # [{row, cabin_class, groups:["ABC","DEF"], deck}]
        "facilities": facilities,            # [{type, after_row, before_row, side: L/C/R, deck}]
        "seats": {s.seat_number: {"zone": s.zone, "traits": s.traits, "restrictions": s.restrictions} for s in l.seats},
    }
