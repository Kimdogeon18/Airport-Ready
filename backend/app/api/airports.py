from time import time
from typing import Literal

from fastapi import APIRouter, HTTPException, Query

from ..airport_maps import AIRPORTS, facility_map, incheon_gate_poi
from ..external.common import ExternalApiError
from ..security import security_status

router = APIRouter(prefix="/api/airports", tags=["공항 안내"])


@router.get("/{code}/security")
def airport_security(
    code: str,
    terminal: Literal["T1", "T2"] | None = None,
    flight_type: Literal["domestic", "international"] | None = None,
):
    try:
        return security_status(code.upper(), terminal, flight_type)
    except ExternalApiError:
        raise HTTPException(502, detail="혼잡도 정보를 불러오지 못했어요.") from None


@router.get("/{code}/facility-map")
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


@router.get("/ICN/gate-location")
def incheon_gate_location(gate: str = Query(pattern=r"^\d{1,3}[A-Za-z]?$")):
    try:
        return {"poi_id": incheon_gate_poi(gate.upper(), int(time() // 300))}
    except ExternalApiError:
        raise HTTPException(502, detail="탑승구 위치를 불러오지 못했어요.") from None
