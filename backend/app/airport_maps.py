import re
from functools import lru_cache
from html.parser import HTMLParser
from math import cos, radians, sin
from time import time
from xml.etree import ElementTree

import requests

from .external.common import ExternalApiError

SITE = "https://www.airport.co.kr"
SVG = "{http://www.w3.org/2000/svg}"
GATE_NUMBER = r"(R\d{1,2}|\d{1,3}[A-Z]?)"
AIRPORTS = {
    "GMP": ("gimpo", "A1101", "2F"),
    "PUS": ("gimhae", "A1102", "2F"),
    "CJU": ("jeju", "A1103", "3F"),
    "TAE": ("daegu", "A1104", "2F"),
    "CJJ": ("cheongju", "A1106", "2F"),
}

@lru_cache(maxsize=256)
def incheon_gate_poi(gate, _cache_interval):
    try:
        response = requests.get(
            "https://www.airport.kr/geomap/getGateInfo.do",
            params={"gateNo": gate, "depOrArrNumber": ""},
            headers={"User-Agent": "Mozilla/5.0", "X-Requested-With": "XMLHttpRequest"},
            timeout=6,
        )
        response.raise_for_status()
        data = response.json()
        poi = data.get("sn") if data.get("count") == 1 else None
    except (requests.RequestException, ValueError, AttributeError):
        raise ExternalApiError("Incheon gate location unavailable") from None
    return poi if type(poi) is int and poi > 0 else None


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


def _svg_position(label, parents):
    if not any(key in label.attrib for key in ("x", "y", "transform")):
        return None
    try:
        x, y = float(label.get("x", 0)), float(label.get("y", 0))
        while label is not None:
            transform = label.get("transform")
            if transform:
                transforms = re.findall(r"([a-zA-Z]+)\(([^()]*)\)", transform)
                for function, args in reversed(transforms):
                    values = [float(value) for value in re.split(r"[\s,]+", args.strip())]
                    if function == "matrix" and len(values) == 6:
                        a, b, c, d, e, f = values
                        x, y = a * x + c * y + e, b * x + d * y + f
                    elif function == "translate" and len(values) in (1, 2):
                        x += values[0]
                        y += values[1] if len(values) == 2 else 0
                    elif function == "rotate" and len(values) in (1, 3):
                        angle = radians(values[0])
                        cx, cy = values[1:] or (0, 0)
                        dx, dy = x - cx, y - cy
                        x, y = cx + cos(angle) * dx - sin(angle) * dy, cy + sin(angle) * dx + cos(angle) * dy
                    else:
                        return None
            label = parents.get(label)
        return x, y
    except ValueError:
        return None


@lru_cache(maxsize=128)
def _map_label_pins(image, label_type, _cache_interval):
    try:
        response = requests.get(image, timeout=6)
        response.raise_for_status()
    except requests.RequestException:
        raise ExternalApiError("Airport map labels unavailable") from None

    try:
        root = ElementTree.fromstring(response.content)
        start_x, start_y, width, height = map(float, root.get("viewBox", "").split())
    except (ElementTree.ParseError, ValueError):
        return []
    if width <= 0 or height <= 0:
        return []

    parents = {child: parent for parent in root.iter() for child in parent}
    next_sibling = {left: right for parent in root.iter() for left, right in zip(parent, list(parent)[1:])}
    pins = []
    for label in root.iter(f"{SVG}text"):
        text = "".join(label.itertext()).strip()
        if label_type == "gate":
            match = re.fullmatch(r"탑승구\s*" + GATE_NUMBER, text, re.I)
            if text == "탑승구":
                number = next_sibling.get(label)
                if number is not None and number.tag == f"{SVG}text":
                    match = re.fullmatch(GATE_NUMBER, "".join(number.itertext()).strip(), re.I)
                    start, end = _svg_position(label, parents), _svg_position(number, parents)
                    if not start or not end or abs(start[1] - end[1]) > height * 0.005 or not 0 < end[0] - start[0] < width * 0.06:
                        match = None
            if not match:
                continue
            name = f"{match[1].upper()}번 탑승구"
        else:
            if re.sub(r"\s+", "", text) != "출발장입구":
                continue
            name = "출발장 입구"
        position = _svg_position(label, parents)
        if position is None:
            continue
        x, y = position
        left, top = (x - start_x) / width * 100, (y - start_y) / height * 100
        if 0 <= left <= 100 and 0 <= top <= 100:
            pins.append({
                "id": f"{label_type}-label-{len(pins)}",
                "name": name,
                "left": left,
                "top": top,
                "width": 0,
            })
    return pins


def facility_map(code, flight_type, floor_id, gate_labels=False, departure_entrances=False):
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
        preferred_floor = "3F" if departure_entrances and code == "GMP" and flight_type == "domestic" else departure_floor
        floor_id = next((floor["id"] for floor in floors if floor["name"] == preferred_floor), floors[0]["id"])
    if all(floor["id"] != floor_id for floor in floors):
        return None

    image = f"{SITE}/ajaxa/fileCpnt/fileView.do?gbn=p03k&pSeq={floor_id}"
    if gate_labels or departure_entrances:
        label_type = "gate" if gate_labels else "entrance"
        return {"floors": floors, "floor_id": floor_id, "image": image, "pins": _map_label_pins(image, label_type, interval)}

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
        "image": image,
        "pins": pins,
    }
