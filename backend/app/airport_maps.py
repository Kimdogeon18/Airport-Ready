import re
from functools import lru_cache
from html.parser import HTMLParser
from time import time

import requests

from .external.common import ExternalApiError

SITE = "https://www.airport.co.kr"
AIRPORTS = {
    "GMP": ("gimpo", "A1101", "2F"),
    "PUS": ("gimhae", "A1102", "2F"),
    "CJU": ("jeju", "A1103", "3F"),
    "TAE": ("daegu", "A1104", "2F"),
    "CJJ": ("cheongju", "A1106", "2F"),
}


@lru_cache(maxsize=128)
def _official_data(site, operation, params, _cache_interval):
    try:
        response = requests.get(
            f"{SITE}/{site}/ajaxf/frFacSvc/{operation}.do",
            params=dict(params),
            headers={"User-Agent": "Mozilla/5.0", "X-Requested-With": "XMLHttpRequest"},
            timeout=6,
        )
        response.raise_for_status()
        data = response.json().get("data")
    except (requests.RequestException, ValueError, AttributeError):
        raise ExternalApiError("Airport map service unavailable") from None
    if not isinstance(data, dict):
        raise ExternalApiError("Airport map data unavailable")
    return data


class _MapPins(HTMLParser):
    def __init__(self, markup):
        super().__init__()
        self.pins = []
        self.feed(markup or "")

    def handle_starttag(self, tag, attrs):
        if tag != "img":
            return
        attrs = dict(attrs)
        icon = re.fullmatch(r"/ajaxa/fileCpnt/fileView\.do\?gbn=p05&pSeq=(\d+)", attrs.get("src") or "")
        if not icon:
            return
        positions = dict(re.findall(r"(?:^|;)\s*(left|top|width):\s*(\d+(?:\.\d+)?)%", attrs.get("style") or ""))
        if positions.keys() < {"left", "top", "width"}:
            return
        left, top, width = (float(positions[key]) for key in ("left", "top", "width"))
        if 0 <= left <= 100 and 0 <= top <= 100 and 0 < width <= 15:
            self.pins.append({
                "name": (attrs.get("data-txt") or attrs.get("alt") or "").strip(),
                "icon": f"{SITE}/ajaxa/fileCpnt/fileView.do?gbn=p05&pSeq={icon[1]}",
                "left": left,
                "top": top,
                "width": width,
            })


def facility_map(code, flight_type, floor_id):
    site, airport_id, departure_floor = AIRPORTS[code]
    # 청주는 공식 지도에서 국내선·국제선 공용 청사를 I로 제공한다.
    building = "I" if code == "CJJ" or flight_type == "international" else "D"
    interval = int(time() // 300)
    catalog = _official_data(
        site, "getFloorList", (("pAirportCd", airport_id), ("pFcltType", building)), interval,
    )
    floors = [
        {"id": row["FCLT_FLR_SEQ"], "name": row["FCLT_FLR_NM"]}
        for row in catalog.get("floorList") or []
    ]
    if not floors:
        return None
    if floor_id is None:
        floor_id = next((floor["id"] for floor in floors if floor["name"] == departure_floor), floors[0]["id"])
    if all(floor["id"] != floor_id for floor in floors):
        return None

    details = _official_data(site, "getFloorObjectInfo", (("pFloorSeq", floor_id),), interval)
    plan = details.get("floorObj") or {}
    pins = [
        {**pin, "id": f"map-{index}"}
        for index, pin in enumerate(_MapPins(plan.get("FCLT_MAP")).pins)
        if pin["name"]
    ]
    for row in details.get("sameFloorObjList") or []:
        name = (row.get("FCLT_NM_KOR") or "").strip()
        markers = _MapPins(row.get("FCLT_MAP")).pins
        if name and markers:
            pins.append({**markers[0], "name": name, "id": f"facility-{row['FCLT_SEQ']}"})

    return {
        "floors": floors,
        "floor_id": floor_id,
        "image": f"{SITE}/ajaxa/fileCpnt/fileView.do?gbn=p03k&pSeq={floor_id}",
        "pins": pins,
    }
