from datetime import date
from time import time
from typing import Literal

from fastapi import FastAPI, HTTPException, Query

from .airport_maps import AIRPORTS, facility_map, incheon_gate_poi
from .departure import DepartureRequest, calculate_departure
from .external.common import ExternalApiError
from .external.kakao import search_address, search_place
from .flights import find_flights, flight_key, normalize_flight_number
from .security import security_status
from .auth import router as auth_router
from .notify.router import router as notify_router
from .seatmap import router as seatmap_router
from .trips import router as trips_router

app = FastAPI(title="Airport Ready API")
# 로그인(구글·카카오), 출발·체크인 알림, 좌석맵, 내 항공편 저장 API — 담당: 이윤성 (backend/README.md)
app.include_router(auth_router)
app.include_router(notify_router)
app.include_router(seatmap_router)
app.include_router(trips_router)


@app.get("/api/departure/places")
def departure_places(q: str = Query(min_length=2, max_length=100)):
    try:
        places = search_place(q)
        if not places:
            places = search_address(q)
    except ExternalApiError:
        raise HTTPException(
            502, detail="주소 검색을 사용할 수 없어요. 현재 위치 또는 이동 시간 직접 입력을 이용하세요."
        ) from None
    return [
        {
            "name": place.get("place_name") or place["address_name"],
            "address": place.get("road_address_name") or place["address_name"],
            "longitude": float(place["x"]),
            "latitude": float(place["y"]),
        }
        for place in places
    ]


@app.post("/api/departure/plan")
def departure_plan(plan: DepartureRequest):
    try:
        return calculate_departure(plan)
    except ValueError as error:
        raise HTTPException(422, detail=str(error)) from None
    except ExternalApiError:
        raise HTTPException(
            502, detail="카카오 길찾기에서 이동 시간을 가져오지 못했어요. 이동 시간을 직접 입력할 수 있어요."
        ) from None


@app.get("/api/flights")
def search_flights(flight_number: str = Query(max_length=16), departure_date: date = Query()):
    number = normalize_flight_number(flight_number)
    if not flight_key(number):
        raise HTTPException(422, detail="올바른 항공편명을 입력하세요.")
    try:
        flights = find_flights(number, departure_date)
    except ExternalApiError:
        raise HTTPException(502, detail="항공편 정보를 불러오지 못했어요. 잠시 후 다시 시도하세요.") from None
    return {"departure_date": departure_date, "flights": flights}


@app.get("/api/airports/{code}/security")
def airport_security(
    code: str,
    terminal: Literal["T1", "T2"] | None = None,
    flight_type: Literal["domestic", "international"] | None = None,
):
    try:
        return security_status(code.upper(), terminal, flight_type)
    except ExternalApiError:
        raise HTTPException(502, detail="혼잡도 정보를 불러오지 못했어요.") from None


@app.get("/api/airports/{code}/facility-map")
def airport_facility_map(
    code: str,
    flight_type: Literal["domestic", "international"],
    floor_id: int | None = None,
    gate_labels: bool = False,
    departure_entrances: bool = False,
):
    code = code.upper()
    if code not in AIRPORTS:
        raise HTTPException(404, detail="지원하는 공항 지도가 없어요.")
    try:
        result = facility_map(code, flight_type, floor_id, gate_labels, departure_entrances)
    except ExternalApiError:
        raise HTTPException(502, detail="공항 지도를 불러오지 못했어요.") from None
    if result is None:
        raise HTTPException(404, detail="공식 층별 안내도가 없어요.")
    return result


@app.get("/api/airports/ICN/gate-location")
def incheon_gate_location(gate: str = Query(pattern=r"^\d{1,3}[A-Za-z]?$")):
    try:
        return {"poi_id": incheon_gate_poi(gate.upper(), int(time() // 300))}
    except ExternalApiError:
        raise HTTPException(502, detail="탑승구 위치를 불러오지 못했어요.") from None
