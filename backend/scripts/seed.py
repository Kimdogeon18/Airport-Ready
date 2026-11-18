"""
초기 데이터 넣기: 공항 기본 목록 + 크롤링한 좌석 배치(seat_layouts, seats)

    cd backend
    alembic upgrade head
    python scripts/seed.py

여러 번 실행해도 된다. 같은 공항 코드는 갱신하고, 같은 (항공사, 기종, 배치 버전)의 좌석은 지우고 다시 넣는다.
좌석 데이터는 ../data/<항공사>/<항공사>_seats.json (crawler/build_seats.py 결과)을 읽는다.
기체 등록번호 → 좌석 배치는 ../data/aircraft_registrations.csv 를 읽는다 (한 대씩 확인해서 채우는 표).
  열: registration(HL8008), airline_code(KE), aircraft_type(B777-300ER), layout_version(seat_layouts 와 같은 값),
      source(확인 근거), verified_on(YYYY-MM-DD)
"""
import csv
import json
from datetime import date
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))

from sqlalchemy import select  # noqa: E402

from app.database import SessionLocal  # noqa: E402
from app.models import AircraftRegistration, Airport, Seat, SeatLayout  # noqa: E402

DATA_DIR = BACKEND.parent / "data"
SEAT_SOURCES = ["koreanair", "airpremia", "trinity"]

# 서비스 초기 대상 공항 (공항 시설·수속 기준은 공항 이용 안내 기능에서 채운다)
AIRPORTS = [
    ("ICN", "인천국제공항", "Asia/Seoul"),
    ("GMP", "김포국제공항", "Asia/Seoul"),
    ("PUS", "김해국제공항", "Asia/Seoul"),
    ("CJU", "제주국제공항", "Asia/Seoul"),
    ("CJJ", "청주국제공항", "Asia/Seoul"),
    ("TAE", "대구국제공항", "Asia/Seoul"),
]


def seed_airports(db) -> int:
    for code, name, tz in AIRPORTS:
        airport = db.get(Airport, code)
        if airport is None:
            db.add(Airport(airport_code=code, airport_name=name, timezone=tz))
        else:
            airport.airport_name, airport.timezone = name, tz
    return len(AIRPORTS)


def map_fields(item: dict) -> dict:
    """좌석맵 그리기용 값: 표시 이름, 열 구조(층 포함), 엔진 위치."""
    deck = {}
    for s in item["seats"]:
        row = int("".join(c for c in s["seat_number"] if c.isdigit()))
        deck[row] = s["traits"].get("deck", 1)
    rows = [{"row": r["row"], "cabin_class": r["cabin_class"], "groups": r["groups"], "deck": deck.get(r["row"], 1)}
            for r in item["cabin_rows"]]
    return {"display_name": item.get("title"), "cabin_rows": rows, "engine_position": item.get("engine_position")}


def seed_seats(db) -> tuple[int, int]:
    layout_count = seat_count = 0
    for name in SEAT_SOURCES:
        path = DATA_DIR / name / f"{name}_seats.json"
        if not path.exists():
            print(f"  건너뜀: {path} 없음 (crawler/build_seats.py 를 먼저 실행)")
            continue
        for item in json.loads(path.read_text(encoding="utf-8"))["layouts"]:
            if item["validation"]["status"] != "ok":
                print(f"  건너뜀(검증 전): {item['title']}")
                continue
            info = item["seat_layout"]
            layout = db.scalar(select(SeatLayout).where(
                SeatLayout.airline_code == info["airline_code"],
                SeatLayout.aircraft_type == info["aircraft_type"],
                SeatLayout.layout_version == info["layout_version"],
            ))
            if layout is None:
                layout = SeatLayout(**info)
                db.add(layout)
            else:
                layout.source_reference = info["source_reference"]
            layout.facilities = item.get("facilities")
            layout.data_sources = item.get("sources")
            for k, v in map_fields(item).items():
                setattr(layout, k, v)
            if layout.layout_id is not None:
                layout.seats.clear()  # cascade 로 기존 좌석 삭제 후 다시 넣는다
                db.flush()
            layout.seats.extend(
                Seat(seat_number=s["seat_number"], zone=s["zone"], traits=s["traits"], restrictions=s["restrictions"])
                for s in item["seats"]
            )
            layout_count += 1
            seat_count += len(item["seats"])
    return layout_count, seat_count


def seed_registrations(db, path: Path = DATA_DIR / "aircraft_registrations.csv") -> int:
    if not path.exists():
        return 0
    count = 0
    with path.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            reg = (row.get("registration") or "").replace("-", "").strip().upper()
            if not reg:
                continue
            layout = db.scalar(select(SeatLayout).where(
                SeatLayout.airline_code == row["airline_code"].strip().upper(),
                SeatLayout.aircraft_type == row["aircraft_type"].strip(),
                SeatLayout.layout_version == row["layout_version"].strip(),
            ))
            if layout is None:
                print(f"  건너뜀: {reg} 의 좌석 배치({row['airline_code']} {row['aircraft_type']} {row['layout_version']}) 없음")
                continue
            item = db.get(AircraftRegistration, reg) or AircraftRegistration(registration=reg)
            item.airline_code = layout.airline_code
            item.layout_id = layout.layout_id
            item.source = (row.get("source") or "").strip() or None
            day = (row.get("verified_on") or "").strip()
            item.verified_on = date.fromisoformat(day) if day else None
            db.add(item)
            count += 1
    return count


def main():
    with SessionLocal() as db:
        airports = seed_airports(db)
        layouts, seats = seed_seats(db)
        db.flush()
        regs = seed_registrations(db)
        db.commit()
    print(f"공항 {airports}개, 좌석 배치 {layouts}개, 좌석 {seats}개, 기체 등록번호 {regs}개를 넣었습니다.")


if __name__ == "__main__":
    main()
