"""
항공편 → 좌석 배치(seat_layouts) 찾기 — 담당: 이윤성.

같은 항공사·기종이라도 좌석 배치가 여러 개일 수 있다 (예: 대한항공 777-300ER 은 277·291·328석,
328석만 일반석이 3-4-3). 그래서 아래 순서로 정한다.

1. 기체 등록번호(인천공항 aircraftRegNo, 예 HL8247)가 aircraft_registrations 에 있으면 → 그 배치로 확정
2. 기종 코드(aircraftSubtype, 예 77W)에 맞는 배치가 하나뿐이고 배치 자료가 완전하면 → 확정
3. 여러 개면 → 확정하지 않고 후보 목록을 준다. 화면에서 사용자가 고르거나(PUT /api/trips/{id}/layout),
   좌석 추천은 common_seats() 처럼 모든 후보에 있는 좌석만 쓴다.

reason: registration(등록번호로 확정) · only_layout(배치가 하나뿐) · multiple_layouts(후보 여러 개)
        · no_layout(우리 데이터에 없는 기종) · unknown_aircraft(기종 정보 없음)
"""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AircraftRegistration, Seat, SeatLayout

# 인천공항 운항정보 기종 코드(IATA 3자리) · ICAO 4자리 → seat_layouts.aircraft_type
_SUBTYPES: dict[str, tuple[str, ...]] = {
    "77W": ("B777-300ER",), "B77W": ("B777-300ER",),
    "773": ("B777-300",), "B773": ("B777-300",),
    "772": ("B777-200ER",), "77E": ("B777-200ER",), "B772": ("B777-200ER",),
    "789": ("B787-9",), "B789": ("B787-9",),
    "78X": ("B787-10",), "781": ("B787-10",), "B78X": ("B787-10",),
    "74H": ("B747-8I",), "748": ("B747-8I",), "B748": ("B747-8I",),
    "388": ("A380-800",), "380": ("A380-800",), "A388": ("A380-800",),
    "359": ("A350-900",), "A359": ("A350-900",),
    "333": ("A330-300",), "A333": ("A330-300",),
    "332": ("A330-200",), "A332": ("A330-200",),
    "339": ("A330-900",), "A339": ("A330-900",),
    "32Q": ("A321neo",), "A21N": ("A321neo",),
    "321": ("A321-200",), "A321": ("A321-200",),
    "223": ("A220-300",), "BCS3": ("A220-300",),
    "7M8": ("B737-8",), "B38M": ("B737-8",),
    "738": ("B737-800",), "73H": ("B737-800",), "B738": ("B737-800",),
    "739": ("B737-900", "B737-900ER"), "B739": ("B737-900", "B737-900ER"),  # 코드로는 900·900ER 구분 불가
    "73J": ("B737-900", "B737-900ER"),
    "777": ("B777-200ER", "B777-300", "B777-300ER"),
    "B777": ("B777-200ER", "B777-300", "B777-300ER"),
    "787": ("B787-8", "B787-9", "B787-10"),
    "B787": ("B787-8", "B787-9", "B787-10"),
    "330": ("A330-200", "A330-300", "A330-900"),
    "A330": ("A330-200", "A330-300", "A330-900"),
    "A321NEO": ("A321neo",), "A321-NEO": ("A321neo",),
}

GENERIC_AIRCRAFT = {"777", "B777", "787", "B787", "330", "A330"}
AIR_PREMIA_VARIANTS = {"9-309", "9-320", "9-326", "9-344"}


def aircraft_types(raw: str | None, airline_code: str | None = None) -> tuple[str, ...]:
    """기종 코드 → seat_layouts.aircraft_type 후보. 이미 'B787-9' 같은 이름이면 그대로."""
    code = (raw or "").strip().upper()
    if not code:
        return ()
    # Incheon can report 773 for KE departures listed as 777-300ER by the airline.
    if airline_code == "KE" and code in {"773", "B773"}:
        return ("B777-300", "B777-300ER")
    # KAC can report A321 for Korean Air's A321neo. A verified tail takes priority.
    if airline_code == "KE" and code in {"321", "A321"}:
        return ("A321-200", "A321neo")
    if code in _SUBTYPES:
        return _SUBTYPES[code]
    return (raw.strip(),)


def _brief(l: SeatLayout) -> dict:
    return {"layout_id": l.layout_id, "aircraft_type": l.aircraft_type, "layout_version": l.layout_version,
            "display_name": l.display_name}


def candidate_layouts(db: Session, airline_code: str | None, aircraft_type: str | None,
                      registration: str | None = None) -> dict:
    """{confirmed, layout_id, candidates[], reason}. confirmed 이면 layout_id 가 그 배치."""
    airline = (airline_code or "").strip().upper()
    reg = (registration or "").replace("-", "").strip().upper()
    if reg:
        known = db.get(AircraftRegistration, reg)
        if (known and known.airline_code == airline == known.layout.airline_code
                and known.source and known.source.strip() and known.verified_on):
            return {"confirmed": True, "layout_id": known.layout_id, "candidates": [_brief(known.layout)],
                    "reason": "registration"}
    types = aircraft_types(aircraft_type, airline)
    if not types:
        return {"confirmed": False, "layout_id": None, "candidates": [], "reason": "unknown_aircraft"}
    layouts = db.scalars(select(SeatLayout).where(SeatLayout.airline_code == airline,
                                                  SeatLayout.aircraft_type.in_(types))
                         .order_by(SeatLayout.aircraft_type, SeatLayout.layout_id)).all()
    # A partial catalog must not turn an unknown 787-9 into the only loaded variant.
    if (airline == "YP" and "B787-9" in types
            and not AIR_PREMIA_VARIANTS.issubset({item.layout_version for item in layouts})):
        return {"confirmed": False, "layout_id": None, "candidates": [], "reason": "no_layout"}
    if not layouts:
        return {"confirmed": False, "layout_id": None, "candidates": [], "reason": "no_layout"}
    ambiguous = ((aircraft_type or "").strip().upper() in GENERIC_AIRCRAFT
                 or airline == "KE" and (aircraft_type or "").strip().upper() in {"321", "A321", "773", "B773"})
    if len(layouts) == 1 and not ambiguous:
        return {"confirmed": True, "layout_id": layouts[0].layout_id, "candidates": [_brief(layouts[0])],
                "reason": "only_layout"}
    return {"confirmed": False, "layout_id": None, "candidates": [_brief(l) for l in layouts],
            "reason": "multiple_layouts"}


def common_seats(db: Session, layout_ids: list[int]) -> list[str]:
    """모든 후보 배치에 같은 번호로 있는 좌석. 배치가 확정되지 않았을 때 추천 범위를 여기로 좁힌다.

    (번호만 같은지 본다. 특성까지 같은지는 추천 쪽에서 후보별 좌석을 보고 판단한다.)
    """
    if not layout_ids:
        return []
    sets = [set(db.scalars(select(Seat.seat_number).where(Seat.layout_id == lid))) for lid in layout_ids]
    common = set.intersection(*sets)
    return sorted(common, key=lambda s: (int("".join(c for c in s if c.isdigit()) or 0), s))
