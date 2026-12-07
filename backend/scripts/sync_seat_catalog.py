"""Add verified missing seat layouts without replacing existing seats or trips.

Read-only by default. --apply creates a SQLite backup before adding new layouts.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import sys

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))

from sqlalchemy import select  # noqa: E402
from sqlalchemy.orm import selectinload  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.models import Seat, SeatLayout  # noqa: E402
from scripts.seed import map_fields, verified_seat_layouts  # noqa: E402
from scripts.sync_aircraft_registrations import backup_sqlite  # noqa: E402


def sync_catalog(db, items, *, apply=False):
    existing = {(x.airline_code, x.aircraft_type, x.layout_version): x for x in db.scalars(
        select(SeatLayout).options(selectinload(SeatLayout.seats)))}
    seen, missing = set(), []
    for item in items:
        info = item['seat_layout']
        key = (info['airline_code'], info['aircraft_type'], info['layout_version'])
        if key in seen:
            raise ValueError(f'{key}: duplicate layout')
        seen.add(key)
        if item['validation']['status'] != 'ok' or not info.get('source_reference'):
            raise ValueError(f'{key}: verified layout and source required')
        numbers = [x['seat_number'] for x in item['seats']]
        if not numbers or len(set(numbers)) != len(numbers):
            raise ValueError(f'{key}: empty or duplicate seats')
        counts = Counter(x['traits']['cabin_class'] for x in item['seats'])
        for cabin, check in item['validation']['counts'].items():
            if counts[cabin] != check['expected']:
                raise ValueError(f'{key}: cabin seat count mismatch')
        row_seats = {str(row['row']) + letter for row in item['cabin_rows']
                     for group in row['groups'] for letter in group if letter != '.'}
        if row_seats != set(numbers):
            raise ValueError(f'{key}: row geometry does not match seats')
        if key in existing:
            if {x.seat_number for x in existing[key].seats} != set(numbers):
                raise ValueError(f'{key}: existing seats differ; manual review required')
        else:
            missing.append(item)
    if not seen:
        raise ValueError('No verified seat layouts found')
    report = {'checked': len(seen), 'existing': len(seen) - len(missing),
              'missing': len(missing), 'new_seats': sum(len(x['seats']) for x in missing)}
    if apply:
        for item in missing:
            layout = SeatLayout(**item['seat_layout'], **map_fields(item),
                                facilities=item.get('facilities'), data_sources=item.get('sources'))
            layout.seats = [Seat(seat_number=x['seat_number'], zone=x['zone'], traits=x['traits'],
                                 restrictions=x['restrictions']) for x in item['seats']]
            db.add(layout)
        db.flush()
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    items = list(verified_seat_layouts())
    with SessionLocal() as db:
        before = sync_catalog(db, items)
        if args.apply and before['missing']:
            backup = backup_sqlite()
            sync_catalog(db, items, apply=True)
            after = sync_catalog(db, items)
            assert not after['missing']
            db.commit()
            print(json.dumps({'before': before, 'after': after, 'backup': str(backup)}))
        else:
            print(json.dumps(before))
            if before['missing']:
                raise SystemExit(1)


if __name__ == '__main__':
    main()
