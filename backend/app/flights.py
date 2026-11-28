from datetime import date, datetime
import re

from . import settings
from .external import iiac, kac
from .external.common import ExternalApiError
from .time_utils import KOREA_TIME, clock

AIRLINES = {"KE": "대한항공", "TW": "트리니티항공", "YP": "에어프레미아"}
FLIGHT_NUMBER_PATTERN = re.compile(r"([A-Z0-9]{2})([0-9]{1,4})([A-Z]?)")


def normalize_flight_number(value: str) -> str:
    return re.sub(r"\s+", "", value).upper()


def flight_key(value: str) -> str:
    match = FLIGHT_NUMBER_PATTERN.fullmatch(normalize_flight_number(value))
    if not match:
        return ""
    airline, number, suffix = match.groups()
    return f"{airline}{int(number)}{suffix}"


def lookup_numbers(value: str) -> tuple[str, ...]:
    number = normalize_flight_number(value)
    match = FLIGHT_NUMBER_PATTERN.fullmatch(number)
    if not match:
        return (number,)
    airline, digits, suffix = match.groups()
    unpadded = str(int(digits))
    return tuple(dict.fromkeys((number, airline + unpadded.zfill(3) + suffix, airline + unpadded + suffix)))


def result(number, departure, arrival, scheduled, source, airline=None, **details):
    return {
        "flight_number": number,
        "airline": airline or AIRLINES.get(number[:2]),
        "departure_airport": departure,
        "arrival_airport": arrival,
        "scheduled_departure": scheduled,
        "source": source,
        **{name: value for name, value in details.items() if value},
    }


def incheon_result(row, day):
    scheduled = str(row.get("scheduleDatetime") or "")
    number = normalize_flight_number(str(row.get("flightId") or ""))
    if len(scheduled) != 12 or not scheduled.startswith(day):
        return None
    estimated = str(row.get("estimatedDatetime") or "")
    return result(
        number, "ICN", row.get("airportCode"), clock(scheduled[8:]), "incheon",
        airline=row.get("airline"), departure_name="인천",
        arrival_name=row.get("airport"),
        estimated_departure=clock(estimated[8:]) if len(estimated) == 12 else None,
        terminal=iiac.TERMINAL.get(row.get("terminalId"), row.get("terminalId")),
        check_in=row.get("chkinRange"), gate=row.get("gateNumber"),
        status=row.get("remark"), aircraft_type=row.get("aircraftSubtype"),
        aircraft_registration=row.get("aircraftRegNo"),
        operating_flight=row.get("masterFlightId"),
    )


def realtime_result(row):
    if row.get("io") not in (None, "O"):
        return None
    number = normalize_flight_number(str(row.get("airFln") or ""))
    return result(
        number, row.get("airport"), row.get("city"), clock(row.get("std")), "realtime",
        airline=row.get("airlineKorean"), departure_name=row.get("boardingKor"),
        arrival_name=row.get("arrivedKor"),
        flight_type={"국내": "domestic", "국제": "international"}.get(row.get("line")),
        estimated_departure=clock(row.get("etd")), gate=row.get("gate"),
        status=row.get("rmkKor"),
    )


def schedule_result(row, departure_date, domestic):
    prefix = "domestic" if domestic else "international"
    day = departure_date.strftime("%Y%m%d")
    weekday = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")[departure_date.weekday()]
    if row.get(prefix + weekday) not in (None, "Y"):
        return None
    start = str(row.get(prefix + "Stdate") or "").replace("-", "")[:8]
    end = str(row.get(prefix + "Eddate") or "").replace("-", "")[:8]
    if (start and day < start) or (end and day > end):
        return None
    if not domestic and row.get("internationalIoType") != "OUT":
        return None
    number = normalize_flight_number(str(row.get(prefix + "Num") or ""))
    departure = row.get("startcityCode") if domestic else row.get("airportCode")
    arrival = row.get("arrivalcityCode") if domestic else row.get("cityCode")
    scheduled = row.get("domesticStartTime") if domestic else row.get("internationalTime")
    return result(
        number, departure, arrival, clock(scheduled), "schedule",
        airline=row.get("airlineKorean"),
        departure_name=row.get("startcity" if domestic else "airport"),
        arrival_name=row.get("arrivalcity" if domestic else "city"),
        flight_type=prefix,
    )


def attach_kac_aircraft(flights, day):
    rows_by_flight = {}
    for flight in flights:
        number = flight["flight_number"]
        departure = flight["departure_airport"]
        if departure == "ICN" or not flight.get("scheduled_departure") or not flight.get("arrival_airport"):
            continue
        if (departure, number) not in rows_by_flight:
            try:
                rows_by_flight[departure, number] = kac.aircraft_status(day, number, departure)
            except (ExternalApiError, ValueError, KeyError, TypeError):
                rows_by_flight[departure, number] = None
        rows = rows_by_flight[departure, number]
        flight["aircraft_lookup_status"] = "unavailable" if rows is None else "not_provided"
        scheduled = day + flight["scheduled_departure"].replace(":", "")
        matches = {
            (
                str(row.get("icaoApmCd") or "").strip().upper(),
                str(row.get("aplRegNo") or "").strip().upper(),
                str(row.get("gate") or "").strip(),
            )
            for row in rows or []
            if row.get("io") == "O"
            and row.get("cdsrYn") != "Y"
            and row.get("airport") == departure
            and row.get("city") == flight["arrival_airport"]
            and str(row.get("std")) == scheduled
            and flight_key(str(row.get("airFln") or "")) == flight_key(number)
        }
        if len(matches) == 1:
            for field, value in zip(("aircraft_type", "aircraft_registration", "gate"), matches.pop()):
                if value and not flight.get(field):
                    flight[field] = value
        if flight.get("aircraft_type") or flight.get("aircraft_registration"):
            flight["aircraft_lookup_status"] = "available"


def find_flights(flight_number: str, departure_date: date) -> list[dict]:
    today = datetime.now(KOREA_TIME).date()
    day = departure_date.strftime("%Y%m%d")
    expected_number = flight_key(flight_number)
    numbers = lookup_numbers(flight_number)
    candidates = {}
    provider_failed = False

    def collect(rows, convert):
        nonlocal provider_failed
        try:
            for number in numbers:
                found = False
                for row in rows(number):
                    flight = convert(row)
                    if not flight or not flight["departure_airport"]:
                        continue
                    if flight_key(flight["flight_number"]) != expected_number:
                        continue
                    identity = (flight["departure_airport"], flight["arrival_airport"], flight["scheduled_departure"])
                    candidates.setdefault(identity, flight)
                    found = True
                if found:
                    return
        except (ExternalApiError, ValueError, KeyError, TypeError):
            provider_failed = True

    if -3 <= (departure_date - today).days <= 6:
        collect(lambda number: iiac.departures(flight_id=number), lambda row: incheon_result(row, day))
    if departure_date == today:
        collect(lambda number: kac.realtime_flights(flight_id=number, departures=True), realtime_result)
    if not candidates and departure_date >= today:
        for domestic in (True, False):
            collect(
                lambda number: kac.schedule(day, flight_num=number, domestic=domestic),
                lambda row: schedule_result(row, departure_date, domestic),
            )

    if not candidates and provider_failed:
        raise ExternalApiError("Flight providers unavailable")
    flights = list(candidates.values())
    for flight in flights:
        if flight["departure_airport"] != "ICN":
            flight["aircraft_lookup_status"] = (
                "not_configured" if not settings.get(kac.AIRCRAFT_KEY) else "outside_window"
            )
    if 0 <= (departure_date - today).days <= 2 and settings.get(kac.AIRCRAFT_KEY):
        attach_kac_aircraft(flights, day)
    return flights
