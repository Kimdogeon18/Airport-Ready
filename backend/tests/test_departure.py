from datetime import datetime, time, timedelta

import pytest

from app import departure
from app.time_utils import KOREA_TIME


def calculate(monkeypatch, *, security=None, airport="ICN", **options):
    day = datetime.now(KOREA_TIME).date() + timedelta(days=2)
    monkeypatch.setattr(departure, "live_security", lambda _plan, _now: security or {"status": "unavailable"})
    plan = departure.DepartureRequest(
        departure_date=day, scheduled_departure="19:50", airport=airport,
        terminal="T1" if airport == "ICN" else None, transport="car", travel_minutes=138, **options,
    )
    return departure.calculate_departure(plan), datetime.combine(day, time(19, 50), KOREA_TIME)


def test_incheon_trinity_evening_flight_uses_counter_midpoint(monkeypatch):
    result, flight_at = calculate(
        monkeypatch, flight_number="TW0101", checked_bag=True, security={"status": "ok", "minutes": 7},
    )
    assert "security_at" not in result
    assert result["counter_window"]["opens_at"] == flight_at.replace(hour=16, minute=50)
    assert result["counter_window"]["closes_at"] == flight_at.replace(hour=19, minute=0)
    assert result["arrive_at"] == flight_at.replace(hour=17, minute=55)
    assert result["leave_at"] == flight_at.replace(hour=15, minute=37)
    assert result["minutes"]["airport_time_adjustment"] == 0
    assert result["minutes"]["security_estimate"] == 15
    assert result["minutes"]["after_security_transit"] == 20
    assert result["minutes"]["gate_ready_before_departure"] == 40


def test_meal_uses_the_time_available_after_security(monkeypatch):
    result, flight_at = calculate(
        monkeypatch, flight_number="TW0101", checked_bag=True, tasks={"meal"},
        security={"status": "ok", "source": "incheon", "minutes": 7},
    )
    assert result["minutes"]["post_security_tasks"] == 45
    assert result["minutes"]["airport_time_adjustment"] == 35
    assert result["arrive_at"] == flight_at.replace(hour=17, minute=20)
    assert result["leave_at"] == flight_at.replace(hour=15, minute=2)


def test_short_airside_task_fits_in_the_existing_arrival_window(monkeypatch):
    result, flight_at = calculate(
        monkeypatch, flight_number="TW0101", online_check_in=True, tasks={"shopping"},
    )
    assert result["minutes"]["post_security_tasks"] == 20
    assert result["minutes"]["airport_time_adjustment"] == 0
    assert result["arrive_at"] == flight_at.replace(hour=17, minute=55)


@pytest.mark.parametrize(("number", "airport", "flight_type", "opening", "cutoff", "lead"), [
    ("TW701", "GMP", "domestic", 90, 30, 60),
    ("TW201", "GMP", "international", 150, 50, 100),
    ("TW0101", "ICN", "international", 180, 50, 115),
    ("YP101", "ICN", "international", 180, 60, 120),
    ("KE1212", "GMP", "domestic", None, 30, 90),
    ("KE81", "ICN", "international", None, 60, 120),
])
def test_counter_windows_and_cutoff_only_fallback(monkeypatch, number, airport, flight_type, opening, cutoff, lead):
    result, flight_at = calculate(
        monkeypatch, airport=airport, flight_number=number, flight_type=flight_type, online_check_in=True,
    )
    assert result["has_airline_cutoff"]
    assert result["minutes"]["check_in_cutoff"] == cutoff
    assert result["counter_window"]["opens_at"] == (
        flight_at - timedelta(minutes=opening) if opening is not None else None
    )
    assert flight_at - result["arrive_at"] == timedelta(minutes=lead)


@pytest.mark.parametrize("arrival_airport", ["SYD", "YVR", "TAS", "FCO"])
def test_incheon_trinity_long_haul_counters_open_earlier(monkeypatch, arrival_airport):
    result, flight_at = calculate(monkeypatch, flight_number="TW501", arrival_airport=arrival_airport)
    assert result["counter_window"]["opens_at"] == flight_at - timedelta(hours=4)
    assert flight_at - result["arrive_at"] == timedelta(minutes=145)


def test_codeshare_uses_the_operating_airline(monkeypatch):
    result, _ = calculate(monkeypatch, flight_number="KE5001", operating_flight="TW0101")
    assert result["minutes"]["check_in_cutoff"] == 50


def test_unknown_carrier_gets_a_labeled_fallback(monkeypatch):
    result, flight_at = calculate(monkeypatch, flight_number="AB123", flight_type="domestic")
    assert not result["has_airline_cutoff"]
    assert flight_at - result["arrive_at"] == timedelta(minutes=120)


@pytest.mark.parametrize(("wait", "shortfall"), [(20, 0), (50, 30)])
def test_busy_airport_plan_flags_tasks_that_do_not_fit_after_opening(monkeypatch, wait, shortfall):
    result, flight_at = calculate(
        monkeypatch, flight_number="YP101", flight_type="international", checked_bag=True, extra_minutes=10,
        tasks={"exchange", "shopping", "lounge"}, security={"status": "ok", "source": "incheon", "minutes": wait},
    )
    assert result["minutes"]["pre_security_tasks"] == 15
    assert result["minutes"]["post_security_tasks"] == 50
    assert result["minutes"]["airport_time_adjustment"] == 60
    assert result["minutes"]["counter_opening_shortfall"] == shortfall
    assert flight_at - result["arrive_at"] == timedelta(minutes=180 + 10)


@pytest.mark.parametrize(("terminal", "destination"), [
    ("탑승동", "T1"), ("P02", "T1"), ("P01", "T1"), ("P03", "T2"), ("T2", "T2"),
])
def test_incheon_route_uses_the_departure_terminal(monkeypatch, terminal, destination):
    def route(_origin, coordinates):
        assert coordinates == departure.TERMINALS["ICN"][destination]
        return {"duration_min": 40, "distance_km": 42.5}

    def security(airport, terminal, _flight_type):
        assert (airport, terminal) == ("ICN", destination)
        return {"status": "unavailable"}

    monkeypatch.setattr(departure, "car_route", route)
    monkeypatch.setattr(departure, "security_status", security)
    plan = departure.DepartureRequest(
        departure_date=datetime.now(KOREA_TIME).date() + timedelta(days=1), scheduled_departure="19:50",
        airport="ICN", terminal=terminal, flight_number="KE81", transport="car",
        origin={"longitude": 126.97, "latitude": 37.55},
    )
    result = departure.calculate_departure(plan)
    assert result["destination_terminal"] == destination
    assert result["minutes"]["travel"] == 40


def test_incheon_calculation_without_a_terminal_allows_manual_travel_time(monkeypatch):
    def unexpected_lookup(*_args):
        pytest.fail("An unknown terminal must not trigger a route or security lookup")

    monkeypatch.setattr(departure, "car_route", unexpected_lookup)
    monkeypatch.setattr(departure, "security_status", unexpected_lookup)
    plan = departure.DepartureRequest(
        departure_date=datetime.now(KOREA_TIME).date() + timedelta(days=1), scheduled_departure="19:50",
        airport="ICN", flight_number="KE81", transport="car", travel_minutes=60,
    )
    result = departure.calculate_departure(plan)
    assert result["security"]["reason"] == "terminal_unknown"
    assert result["minutes"]["travel"] == 60

    with pytest.raises(ValueError, match="출발 터미널을 선택하세요"):
        departure.calculate_departure(plan.model_copy(update={
            "travel_minutes": None,
            "origin": departure.Coordinates(longitude=126.97, latitude=37.55),
        }))
