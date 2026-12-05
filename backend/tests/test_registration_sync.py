from datetime import date

import pytest
from sqlalchemy import func, select

from app.models import AircraftRegistration, Seat, SeatLayout
from scripts.sync_aircraft_registrations import BACKEND, read_aircraft_registrations, sync_registrations

RECORD = ('HL7553', ('KE', 'A330-300', '300-276'), 'https://source.example/HL7553', date(2026, 11, 24))


def layout(db, version='300-276'):
    item = SeatLayout(airline_code='KE', aircraft_type='A330-300', layout_version=version)
    item.seats.append(Seat(seat_number='28A', traits={'window': True}))
    db.add(item)
    db.commit()
    return item


def test_missing_mapping_is_detected_without_changing_seats(client):
    with client.db() as db:
        original = layout(db)
        seat_id = original.seats[0].seat_id
        assert sync_registrations(db, [RECORD])['missing'] == 1
        assert db.get(AircraftRegistration, 'HL7553') is None
        sync_registrations(db, [RECORD], apply=True)
        db.commit()
        assert db.get(AircraftRegistration, 'HL7553').layout_id == original.layout_id
        assert db.scalar(select(func.count()).select_from(Seat)) == 1
        assert original.seats[0].seat_id == seat_id
        assert sync_registrations(db, [RECORD], apply=True) == {'checked': 1, 'missing': 0, 'incomplete': 0, 'verified': 1}


def test_conflicting_existing_mapping_is_preserved_and_plan_is_atomic(client):
    with client.db() as db:
        layout(db)
        wrong = layout(db, '300-272')
        db.add(AircraftRegistration(registration='HL7553', airline_code='KE', layout_id=wrong.layout_id,
                                   source='https://newer.example', verified_on=date(2026, 12, 1)))
        db.commit()
        other = ('HL7554', *RECORD[1:])
        with pytest.raises(ValueError, match='conflicts'):
            sync_registrations(db, [other, RECORD], apply=True)
        assert db.get(AircraftRegistration, 'HL7554') is None
        assert db.get(AircraftRegistration, 'HL7553').layout_id == wrong.layout_id


def test_unverified_sources_are_rejected(client):
    with client.db() as db:
        layout(db)
        with pytest.raises(ValueError, match='source/date'):
            sync_registrations(db, [(*RECORD[:2], '', None)], apply=True)
        assert db.get(AircraftRegistration, 'HL7553') is None


def test_entire_registration_catalog_can_attach_verified_flight_layouts(client, monkeypatch):
    from app import flight_layouts

    records = list(read_aircraft_registrations(BACKEND.parent / 'data/aircraft_registrations.csv'))
    assert records
    with client.db() as db:
        for airline, aircraft, version in {record[1] for record in records}:
            db.add(SeatLayout(airline_code=airline, aircraft_type=aircraft, layout_version=version))
        db.commit()
        before = sync_registrations(db, records)
        assert before['missing'] == len(records)
        sync_registrations(db, records, apply=True)
        db.commit()
    monkeypatch.setattr(flight_layouts, 'SessionLocal', client.db)
    flights = [{'flight_number': airline + '123', 'aircraft_registration': reg}
               for reg, (airline, _, _), _, _ in records]
    flight_layouts.attach_verified_layouts(flights)
    for flight, (_, (airline, aircraft, version), _, _) in zip(flights, records):
        assert flight['verified_seat_layout'] == {
            'airline_code': airline, 'aircraft_type': aircraft, 'layout_version': version,
        }
    hl7553 = next(flight for flight in flights if flight['aircraft_registration'] == 'HL7553')
    assert hl7553['verified_seat_layout']['layout_version'] == '300-276'


def test_missing_catalog_is_not_reported_as_success(client):
    with client.db() as db, pytest.raises(ValueError, match='No aircraft'):
        sync_registrations(db, [])
