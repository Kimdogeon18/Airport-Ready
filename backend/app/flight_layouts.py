import logging

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from .database import SessionLocal
from .models import AircraftRegistration, SeatLayout

logger = logging.getLogger(__name__)


def attach_verified_layouts(flights: list[dict]) -> None:
    registrations = [
        (flight.get("aircraft_registration") or "").strip().replace("-", "").upper()
        for flight in flights
    ]
    lookup = {registration for registration in registrations if registration}
    if not lookup:
        return

    statement = (
        select(
            AircraftRegistration.registration, SeatLayout.airline_code,
            SeatLayout.aircraft_type, SeatLayout.layout_version,
        )
        .join(SeatLayout, AircraftRegistration.layout_id == SeatLayout.layout_id)
        .where(
            AircraftRegistration.registration.in_(lookup),
            AircraftRegistration.airline_code == SeatLayout.airline_code,
            AircraftRegistration.source.is_not(None),
            AircraftRegistration.source != "",
            AircraftRegistration.verified_on.is_not(None),
        )
    )
    try:
        with SessionLocal() as db:
            layouts = {row.registration: row for row in db.execute(statement)}
    except SQLAlchemyError as error:
        logger.warning("Verified aircraft layouts unavailable (%s)", type(error).__name__)
        return

    for flight, registration in zip(flights, registrations):
        layout = layouts.get(registration)
        operating_number = flight.get("operating_flight") or flight["flight_number"]
        if layout and layout.airline_code == operating_number.strip()[:2].upper():
            flight["verified_seat_layout"] = {
                "airline_code": layout.airline_code,
                "aircraft_type": layout.aircraft_type,
                "layout_version": layout.layout_version,
            }
