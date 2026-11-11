from datetime import date, datetime, timedelta, timezone
import re

from .external import iiac, kac
from .external.common import ExternalApiError

KOREA_TIME = timezone(timedelta(hours=9))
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


def clock(value) -> str | None:
    text = str(value or "").strip().replace(":", "")
    if not text.isdigit() or len(text) not in (3, 4):
        return None
    text = text.zfill(4)
    if int(text[:2]) > 23 or int(text[2:]) > 59:
        return None
    return f"{text[:2]}:{text[2:]}"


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
    return list(candidates.values())
