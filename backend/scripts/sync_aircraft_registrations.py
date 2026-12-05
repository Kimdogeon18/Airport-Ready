"""Audit or restore verified aircraft mappings without rebuilding seats.

Default is read-only; --apply backs up a file-backed SQLite DB before changes.
Conflicting mappings are rejected rather than overwritten.
"""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sqlite3
import sys

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))

from sqlalchemy import select  # noqa: E402
from app.database import SessionLocal, engine  # noqa: E402
from app.models import AircraftRegistration, SeatLayout  # noqa: E402
from scripts.seed import read_aircraft_registrations  # noqa: E402


def sync_registrations(db, records, *, apply=False):
    plans = []
    seen = set()
    for registration, (airline, aircraft, version), source, verified_on in records:
        if registration in seen:
            raise ValueError(f'{registration}: duplicate registration')
        seen.add(registration)
        if not source or not source.strip() or verified_on is None:
            raise ValueError(f'{registration}: verification source/date required')
        layout = db.execute(select(SeatLayout).where(
            SeatLayout.airline_code == airline, SeatLayout.aircraft_type == aircraft,
            SeatLayout.layout_version == version,
        )).scalar_one_or_none()
        if layout is None:
            raise ValueError(f'{registration}: matching seat layout missing')
        item = db.get(AircraftRegistration, registration)
        if item and (item.airline_code != airline or item.layout_id != layout.layout_id):
            raise ValueError(f'{registration}: existing mapping conflicts; manual review required')
        status = 'missing' if item is None else 'incomplete' if not (item.source and item.source.strip() and item.verified_on) else 'verified'
        plans.append((registration, airline, layout.layout_id, source, verified_on, item, status))
    if not plans:
        raise ValueError('No aircraft registration records found; check the CSV path.')
    report = {'checked': len(plans), **{key: sum(plan[-1] == key for plan in plans)
                                      for key in ('missing', 'incomplete', 'verified')}}
    if apply:
        for registration, airline, layout_id, source, verified_on, item, status in plans:
            if status == 'missing':
                db.add(AircraftRegistration(registration=registration, airline_code=airline,
                       layout_id=layout_id, source=source, verified_on=verified_on))
            elif status == 'incomplete':
                if not item.source or not item.source.strip():
                    item.source = source
                if item.verified_on is None:
                    item.verified_on = verified_on
        db.flush()
    return report


def backup_sqlite():
    if engine.dialect.name != 'sqlite' or not engine.url.database or engine.url.database == ':memory:':
        raise ValueError('Automatic backup requires file-backed SQLite; back up other databases separately.')
    source = Path(engine.url.database).resolve()
    if not source.is_file():
        raise ValueError('Existing database file not found; refusing to create an empty database.')
    folder = BACKEND / 'backups'
    folder.mkdir(mode=0o700, exist_ok=True)
    folder.chmod(0o700)
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    target = folder / f'before-registration-sync-{stamp}.sqlite3'
    descriptor = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    os.close(descriptor)
    with sqlite3.connect(f'file:{source.as_posix()}?mode=ro', uri=True) as old, sqlite3.connect(target) as backup:
        old.backup(backup)
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--csv', type=Path, default=BACKEND.parent / 'data/aircraft_registrations.csv')
    args = parser.parse_args()
    os.chdir(BACKEND)
    records = list(read_aircraft_registrations(args.csv))
    with SessionLocal() as db:
        report = sync_registrations(db, records)
        if args.apply and (report['missing'] or report['incomplete']):
            backup = backup_sqlite()
            sync_registrations(db, records, apply=True)
            after = sync_registrations(db, records)
            assert not after['missing'] and not after['incomplete']
            db.commit()
            print(json.dumps({'before': report, 'after': after, 'backup': str(backup)}))
        else:
            print(json.dumps(report))
            if report['missing'] or report['incomplete']:
                raise SystemExit(1)


if __name__ == '__main__':
    main()
