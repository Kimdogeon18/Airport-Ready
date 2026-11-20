from datetime import date

from fastapi import APIRouter, HTTPException, Query

from ..external.common import ExternalApiError
from ..flight_layouts import attach_verified_layouts
from ..flights import find_flights, flight_key, normalize_flight_number

router = APIRouter(prefix="/api", tags=["항공편"])


@router.get("/flights")
def search_flights(flight_number: str = Query(max_length=16), departure_date: date = Query()):
    number = normalize_flight_number(flight_number)
    if not flight_key(number):
        raise HTTPException(422, detail="올바른 항공편명을 입력하세요.")
    try:
        flights = find_flights(number, departure_date)
    except ExternalApiError:
        raise HTTPException(502, detail="항공편 정보를 불러오지 못했어요. 잠시 후 다시 시도하세요.") from None
    attach_verified_layouts(flights)
    return {"departure_date": departure_date, "flights": flights}
