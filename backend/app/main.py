from datetime import date
from typing import Literal

from fastapi import FastAPI, HTTPException, Query

from .airport_maps import AIRPORTS, facility_map
from .external.common import ExternalApiError
from .flights import find_flights, flight_key, normalize_flight_number
from .security import security_status

app = FastAPI(title="Airport Ready API")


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
):
    code = code.upper()
    if code not in AIRPORTS:
        raise HTTPException(404, detail="지원하는 공항 지도가 없어요.")
    try:
        result = facility_map(code, flight_type, floor_id)
    except ExternalApiError:
        raise HTTPException(502, detail="공항 지도를 불러오지 못했어요.") from None
    if result is None:
        raise HTTPException(404, detail="공식 층별 안내도가 없어요.")
    return result
