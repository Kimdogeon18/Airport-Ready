"""등록번호·기종 → 좌석 배치 후보 처리 테스트 (같은 기종에 배치가 여러 개인 경우)."""
from datetime import date

from app.layouts import aircraft_types, candidate_layouts, common_seats
from app.models import AircraftRegistration, Seat, SeatLayout
from tests.test_trips import flight_payload, login


def _layouts(db):
    """대한항공 777-300ER 세 가지 배치 + 787-9 하나 (좌석 번호만 일부 다르게)."""
    out = {}
    for ver, seats in (("277", ["28A", "28B", "40A"]), ("291", ["28A", "28B", "41A"]), ("328", ["28A", "28B", "28E"])):
        l = SeatLayout(airline_code="KE", aircraft_type="B777-300ER", layout_version=ver, display_name=f"777-300ER ({ver}석)")
        l.seats.extend(Seat(seat_number=n, traits={}) for n in seats)
        db.add(l)
        out[ver] = l
    out["789"] = SeatLayout(airline_code="KE", aircraft_type="B787-9", layout_version="278", display_name="787-9 (278석)")
    db.add(out["789"])
    db.commit()
    return {k: v.layout_id for k, v in out.items()}


def test_subtype_codes():
    assert aircraft_types("77W") == ("B777-300ER",) and aircraft_types("b789") == ("B787-9",)
    assert aircraft_types("73H") == ("B737-800",)
    assert aircraft_types("739") == ("B737-900", "B737-900ER")
    assert aircraft_types("B787-10") == ("B787-10",) and aircraft_types(None) == ()


def test_generic_model_does_not_confirm_a_single_incomplete_catalog(client):
    with client.db() as db:
        _layouts(db)
        result = candidate_layouts(db, "KE", "787")
        assert not result["confirmed"]
        assert result["reason"] == "multiple_layouts"
        assert {r["aircraft_type"] for r in result["candidates"]} == {"B787-9"}
        assert candidate_layouts(db, "KE", "789")["confirmed"]


def test_korean_air_773_keeps_both_777_variants_until_verified(client):
    with client.db() as db:
        ids = _layouts(db)
        layout = SeatLayout(airline_code="KE", aircraft_type="B777-300", layout_version="338")
        db.add(layout)
        db.flush()
        db.add(AircraftRegistration(registration="HL8008", airline_code="KE", layout_id=ids["328"],
                                    source="테스트", verified_on=date(2026, 11, 18)))
        db.commit()
        matches = candidate_layouts(db, "KE", "773")
        assert not matches["confirmed"]
        assert {item["layout_id"] for item in matches["candidates"]} == {layout.layout_id, ids["277"], ids["291"], ids["328"]}
        assert candidate_layouts(db, "KE", "773", "HL8008")["layout_id"] == ids["328"]


def test_korean_air_a321_keeps_neo_candidates_until_registration_is_verified(client):
    with client.db() as db:
        neo = SeatLayout(airline_code="KE", aircraft_type="A321neo", layout_version="neo-182")
        old = SeatLayout(airline_code="KE", aircraft_type="A321-200", layout_version="200-174")
        db.add_all([neo, old])
        db.flush()
        db.add(AircraftRegistration(registration="HL8589", airline_code="KE", layout_id=neo.layout_id,
                                   source="verified source", verified_on=date(2026, 12, 7)))
        db.commit()
        unresolved = candidate_layouts(db, "KE", "A321")
        assert not unresolved["confirmed"]
        assert {item["aircraft_type"] for item in unresolved["candidates"]} == {"A321-200", "A321neo"}
        assert candidate_layouts(db, "KE", "A321", "HL8589")["layout_id"] == neo.layout_id


def test_candidates_registration_single_and_multiple(client):
    with client.db() as db:
        ids = _layouts(db)
        multi = candidate_layouts(db, "KE", "77W", "HL0000")
        assert not multi["confirmed"] and multi["reason"] == "multiple_layouts" and len(multi["candidates"]) == 3
        assert common_seats(db, [c["layout_id"] for c in multi["candidates"]]) == ["28A", "28B"]
        assert candidate_layouts(db, "KE", "789")["layout_id"] == ids["789"]          # 배치가 하나뿐이면 확정
        assert candidate_layouts(db, "TW", "77W")["reason"] == "no_layout"
        db.add(AircraftRegistration(registration="HL8008", airline_code="KE", layout_id=ids["328"],
                                    source="테스트", verified_on=date(2026, 11, 18)))
        db.commit()
        reg = candidate_layouts(db, "KE", "77W", "hl-8008")                             # 등록번호로 확정
        assert reg["confirmed"] and reg["layout_id"] == ids["328"] and reg["reason"] == "registration"


def test_air_premia_incomplete_catalog_requires_matching_registration(client):
    with client.db() as db:
        layout = SeatLayout(airline_code="YP", aircraft_type="B787-9", layout_version="9-309")
        db.add(layout)
        db.flush()
        db.add(AircraftRegistration(registration="HL8387", airline_code="YP", layout_id=layout.layout_id,
                                    source="테스트", verified_on=date(2026, 11, 24)))
        db.commit()

        for reg in (None, "HL8516"):
            unknown = candidate_layouts(db, "YP", "789", reg)
            assert not unknown["confirmed"] and not unknown["candidates"]

        known = candidate_layouts(db, "YP", "789", "HL8387")
        assert known["confirmed"] and known["layout_id"] == layout.layout_id


def test_complete_air_premia_catalog_offers_all_verified_variants(client):
    with client.db() as db:
        for version in ('9-309', '9-320', '9-326', '9-344'):
            db.add(SeatLayout(airline_code='YP', aircraft_type='B787-9', layout_version=version))
        db.commit()
        result = candidate_layouts(db, 'YP', '789', 'HL9999')
        assert not result['confirmed']
        assert {x['layout_version'] for x in result['candidates']} == {'9-309', '9-320', '9-326', '9-344'}


def test_trip_layout_flow(client):
    with client.db() as db:
        ids = _layouts(db)
    login(client)
    r = client.post("/api/trips", json={**flight_payload(), "aircraft_registration": "HL0000"})
    t = r.json()
    assert r.status_code == 201 and t["aircraft_registration"] == "HL0000"
    assert t["layout_id"] is None and t["layout"]["reason"] == "multiple_layouts"
    tid = t["trip_id"]
    got = client.get(f"/api/trips/{tid}/layouts").json()
    assert len(got["candidates"]) == 3 and got["common_seats"] == ["28A", "28B"] and got["selected_layout_id"] is None
    assert client.put(f"/api/trips/{tid}/layout", json={"layout_id": ids["789"]}).status_code == 409  # 다른 기종
    assert client.put(f"/api/trips/{tid}/layout", json={"layout_id": ids["328"]}).json()["layout_id"] == ids["328"]
    # 같은 편을 다시 저장해도 고른 배치는 유지, 기종이 바뀌면 다시 정한다
    assert client.post("/api/trips", json={**flight_payload(), "aircraft_registration": "HL0000"}).json()["layout_id"] == ids["328"]
    changed = client.post("/api/trips", json={**flight_payload(), "aircraft_type": "789"}).json()
    assert changed["layout_id"] == ids["789"] and changed["layout"]["reason"] == "only_layout"
    login(client, "other-user")
    assert client.get(f"/api/trips/{tid}/layouts").status_code == 404


def test_save_trip_carries_an_explicit_layout_choice_and_can_clear_it(client):
    with client.db() as db:
        ids = _layouts(db)
    login(client)
    flight = flight_payload()
    choice = {"airline_code": "KE", "aircraft_type": "B777-300ER", "layout_version": "328"}
    saved = client.post("/api/trips", json={**flight, "seat_layout": choice})
    assert saved.status_code == 201
    assert saved.json()["layout_id"] == ids["328"]
    assert client.get("/api/trips").json()[0]["seat_layout"] == choice
    assert client.post("/api/trips", json=flight).json()["seat_layout"] == choice
    wrong = {"airline_code": "KE", "aircraft_type": "B787-9", "layout_version": "278"}
    assert client.post("/api/trips", json={**flight, "seat_layout": wrong}).json()["seat_layout"] == choice
    assert client.post("/api/trips", json={**flight, "seat_layout": None}).json()["seat_layout"] is None
