from copy import deepcopy
from collections import Counter
from pathlib import Path
import json

import pytest
from sqlalchemy import func, select

from app.models import Seat, SeatLayout
from scripts.seed import map_fields
from scripts.sync_seat_catalog import sync_catalog

DATA = Path(__file__).resolve().parents[2] / 'data'


def catalog():
    return json.loads((DATA / 'airpremia/airpremia_seats.json').read_text(encoding='utf8'))['layouts']


def insert_layout(db, item):
    layout = SeatLayout(**item['seat_layout'], **map_fields(item), facilities=item['facilities'])
    layout.seats = [Seat(seat_number=x['seat_number'], zone=x['zone'], traits=x['traits'],
                         restrictions=x['restrictions']) for x in item['seats']]
    db.add(layout)
    db.commit()
    return layout


def test_catalog_sync_is_additive_read_only_and_idempotent(client):
    items = catalog()
    with client.db() as db:
        old = insert_layout(db, items[0])
        before = {seat.seat_number: seat.seat_id for seat in old.seats}
        assert sync_catalog(db, items) == {'checked': 4, 'existing': 1, 'missing': 3, 'new_seats': 990}
        assert db.scalar(select(func.count()).select_from(SeatLayout)) == 1
        sync_catalog(db, items, apply=True)
        db.commit()
        assert {seat.seat_number: seat.seat_id for seat in old.seats} == before
        assert db.scalar(select(func.count()).select_from(Seat)) == 1299
        assert sync_catalog(db, items, apply=True)['missing'] == 0


def test_catalog_conflict_cannot_partially_add_new_layouts(client):
    items = catalog()
    with client.db() as db:
        old = insert_layout(db, items[0])
        old.seats.pop()
        db.commit()
        with pytest.raises(ValueError, match='existing seats differ'):
            sync_catalog(db, [*items[1:], items[0]], apply=True)
        assert db.scalar(select(func.count()).select_from(SeatLayout)) == 1


def test_catalog_rejects_wrong_official_counts(client):
    bad = deepcopy(catalog()[1])
    bad['validation']['counts']['Y']['expected'] += 1
    with client.db() as db, pytest.raises(ValueError, match='count mismatch'):
        sync_catalog(db, [bad], apply=True)


def test_new_air_premia_rows_and_exit_seats_match_official_images():
    for item in catalog()[1:]:
        version = item['seat_layout']['layout_version']
        seats = {x['seat_number']: x for x in item['seats']}
        counts = Counter(x['traits']['cabin_class'] for x in item['seats'])
        assert sum(counts.values()) == int(version.split('-')[1])
        expected = ({f'{r}{letter}' for r, letters in [(9, 'ABC'), (27, 'ABC'), (28, 'GHJ')] for letter in letters}
                    if version == '9-344' else
                    {f'{r}{letter}' for r, letters in [(13, 'ABC'), (26, 'ABC'), (27, 'GHJ')] for letter in letters})
        assert {n for n, s in seats.items() if s['traits']['exit_row']} == expected
        assert all(seats[n]['restrictions']['exit_row_requirements'] for n in expected)
        assert all(seats[f'{r}{letter}']['restrictions']['disabled_designated'] for r in (12, 14) for letter in 'DEF')
        assert '40D' in seats and '9D' not in seats
        assert ('41G' in seats) == (version == '9-344')
        assert ('6A' in seats and seats['6A']['traits']['cabin_class'] == 'Y') == (version != '9-320')


def test_registration_evidence_matches_catalog_and_all_previously_missing_aircraft():
    from scripts.seed import read_aircraft_registrations

    evidence = json.loads((DATA / 'registration_verification_20261207.json').read_text(encoding='utf8'))
    records = {reg: key for reg, key, _, _ in read_aircraft_registrations(DATA / 'aircraft_registrations.csv')}
    layouts = {}
    for name in ('koreanair', 'airpremia', 'trinity'):
        for item in json.loads((DATA / name / f'{name}_seats.json').read_text(encoding='utf8'))['layouts']:
            info = item['seat_layout']
            layouts[info['airline_code'], info['aircraft_type'], info['layout_version']] = item
    assert evidence['checked'] == len(evidence['aircraft']) == 58
    assert len(records) == 194
    for row in evidence['aircraft']:
        key = (row['airline_code'], row['aircraft_type'], row['layout_version'])
        assert records[row['registration']] == key
        counts = Counter(x['traits']['cabin_class'] for x in layouts[key]['seats'])
        assert dict(counts) == row['cabin_counts']
