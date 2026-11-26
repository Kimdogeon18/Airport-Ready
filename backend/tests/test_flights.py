from datetime import datetime, timedelta

import pytest

from app import flights
from app.external.common import ExternalApiError
from app.time_utils import KOREA_TIME


@pytest.mark.parametrize("aircraft_available", [True, False])
def test_kac_aircraft_details_preserve_the_flight_when_provider_is_unavailable(monkeypatch, aircraft_available):
    departure_date = datetime.now(KOREA_TIME).date()
    day = departure_date.strftime("%Y%m%d")
    monkeypatch.setenv(flights.kac.AIRCRAFT_KEY, "test-key")
    monkeypatch.setattr(flights.iiac, "departures", lambda **_: [])
    monkeypatch.setattr(flights.kac, "realtime_flights", lambda flight_id, **_: [{
        "airFln": "TW331", "airport": "CJU", "city": "KIX", "std": "1600",
        "io": "O", "line": "국제", "gate": "20",
    }] if flight_id == "TW331" else [])

    def aircraft_status(requested_day, number, airport):
        assert (requested_day, number, airport) == (day, "TW331", "CJU")
        if not aircraft_available:
            raise ExternalApiError("service unavailable")
        row = {
            "airFln": "TW0331", "std": day + "1600", "city": "KIX", "airport": "CJU",
            "io": "O", "icaoApmCd": "B738", "aplRegNo": "HL8001", "gate": "21",
        }
        return [
            {**row, "io": "I", "aplRegNo": "HL8002"},
            {**row, "std": (departure_date + timedelta(days=1)).strftime("%Y%m%d") + "1600", "aplRegNo": "HL8003"},
            {**row, "cdsrYn": "Y", "aplRegNo": "HL8004"},
            {**row, "city": "CJU", "airport": "KIX", "aplRegNo": "HL8005"},
            row,
        ]

    monkeypatch.setattr(flights.kac, "aircraft_status", aircraft_status)
    flight, = flights.find_flights("TW0331", departure_date)
    assert flight["gate"] == "20"
    assert flight.get("aircraft_type") == ("B738" if aircraft_available else None)
    assert flight.get("aircraft_registration") == ("HL8001" if aircraft_available else None)
    assert flight["aircraft_lookup_status"] == ("available" if aircraft_available else "unavailable")


def test_missing_aircraft_configuration_is_not_reported_as_pending_data(monkeypatch):
    monkeypatch.delenv(flights.kac.AIRCRAFT_KEY, raising=False)
    monkeypatch.setattr(flights.iiac, "departures", lambda **_: [])
    monkeypatch.setattr(flights.kac, "realtime_flights", lambda **_: [{
        "airFln": "KE1811", "airport": "GMP", "city": "PUS", "std": "0755",
        "io": "O", "line": "국내", "gate": "20",
    }])
    monkeypatch.setattr(flights.kac, "aircraft_status", lambda *_: pytest.fail("No configured key"))
    flight, = flights.find_flights("KE1811", datetime.now(KOREA_TIME).date())
    assert flight["aircraft_lookup_status"] == "not_configured"
    assert flight["gate"] == "20"


@pytest.mark.parametrize("rows", [[], [{
    "airFln": "KE1811", "std": "202611270755", "city": "PUS", "airport": "GMP",
    "io": "O", "icaoApmCd": "B738", "aplRegNo": "HL8001",
}]])
def test_empty_or_wrong_day_aircraft_rows_do_not_invent_a_layout(monkeypatch, rows):
    monkeypatch.setattr(flights.kac, "aircraft_status", lambda *_: rows)
    flight = {"flight_number": "KE1811", "departure_airport": "GMP", "arrival_airport": "PUS",
              "scheduled_departure": "07:55"}
    flights.attach_kac_aircraft([flight], "20261126")
    assert flight["aircraft_lookup_status"] == "not_provided"
    assert not flight.get("aircraft_type")


def test_kac_ke1811_actual_response_uses_airport_as_departure(monkeypatch):
    monkeypatch.setattr(flights.kac, "aircraft_status", lambda *_: [{
        "airFln": "KE1811", "std": "202611260755", "city": "PUS", "airport": "GMP",
        "io": "O", "icaoApmCd": "BCS3", "aplRegNo": "HL7200", "gate": None, "cdsrYn": "N",
    }])
    flight = {"flight_number": "KE1811", "departure_airport": "GMP", "arrival_airport": "PUS",
              "scheduled_departure": "07:55"}
    flights.attach_kac_aircraft([flight], "20261126")
    assert flight["aircraft_type"] == "BCS3"
    assert flight["aircraft_registration"] == "HL7200"
    assert flight["aircraft_lookup_status"] == "available"
