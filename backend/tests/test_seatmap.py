"""좌석맵 API 테스트 (메모리 SQLite)."""
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.database import get_db
from app.models import Seat, SeatLayout
from app.seatmap import router


def test_seat_layout_api(client):
    with client.db() as db:
        l = SeatLayout(airline_code="KE", aircraft_type="A321neo", layout_version="neo-test", display_name="A321-neo (테스트)",
                       cabin_rows=[{"row": 28, "cabin_class": "Y", "groups": ["ABC", "DEF"], "deck": 1}],
                       facilities=[{"type": "exit", "after_row": None, "before_row": 28, "side": "L", "deck": 1, "position": -0.5}],
                       engine_position=10.5)
        l.seats = [Seat(seat_number=f"28{x}", zone="front", traits={"cabin_class": "Y", "window": x in "AF"}, restrictions=None)
                   for x in "ABCDEF"]
        db.add(l)
        db.commit()
        lid = l.layout_id
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_db] = client.app.dependency_overrides[get_db]
    c = TestClient(app)

    lst = c.get("/api/seat-layouts?airline=ke").json()
    assert lst == [{"layout_id": lid, "airline_code": "KE", "airline_name": "대한항공", "aircraft_type": "A321neo",
                    "layout_version": "neo-test", "display_name": "A321-neo (테스트)", "seat_count": 6}]
    d = c.get(f"/api/seat-layouts/{lid}").json()
    assert d["rows"][0]["groups"] == ["ABC", "DEF"]
    assert d["facilities"] == [{"type": "exit", "after_row": None, "before_row": 28, "side": "L", "deck": 1}]
    assert d["seats"]["28A"]["traits"]["window"] is True and len(d["seats"]) == 6
    assert c.get("/api/seat-layouts/999").status_code == 404
