from fastapi import APIRouter, HTTPException, Query

from ..departure import DepartureRequest, calculate_departure
from ..external.common import ExternalApiError
from ..external.kakao import search_address, search_place

router = APIRouter(prefix="/api/departure", tags=["출발시간"])


@router.get("/places")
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


@router.post("/plan")
def departure_plan(plan: DepartureRequest):
    try:
        return calculate_departure(plan)
    except ValueError as error:
        raise HTTPException(422, detail=str(error)) from None
    except ExternalApiError:
        raise HTTPException(
            502, detail="카카오 길찾기에서 이동 시간을 가져오지 못했어요. 이동 시간을 직접 입력할 수 있어요."
        ) from None
