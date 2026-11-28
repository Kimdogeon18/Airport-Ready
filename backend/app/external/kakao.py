"""
카카오 API (키: KAKAO_REST_API_KEY, 헤더 "Authorization: KakaoAK <키>")

| 함수 | API | 상태 (2026-11-06) |
|---|---|---|
| car_route | 카카오모빌리티 자동차 길찾기 apis-navi.kakaomobility.com/v1/directions | 동작 |
| search_place / search_address | 로컬 키워드·주소 검색 dapi.kakao.com/v2/local/... | 앱에서 '카카오맵' 사용 설정이 꺼져 있어 403 |

KAKAO_JAVASCRIPT_KEY 는 화면(프론트엔드)에서 지도를 그릴 때 쓴다. 서버에서는 쓰지 않는다.
"""
from math import ceil
from urllib.parse import urlsplit

import requests

from .common import TIMEOUT, ExternalApiError, key

LOCAL = "https://dapi.kakao.com/v2/local/search"
NAVI = "https://apis-navi.kakaomobility.com/v1/directions"


def _get(url: str, params: dict) -> dict:
    k = key("KAKAO_REST_API_KEY")
    try:
        r = requests.get(url, params=params, headers={"Authorization": f"KakaoAK {k}"}, timeout=TIMEOUT)
    except requests.RequestException as e:
        raise ExternalApiError(f"{url} 연결 실패: {type(e).__name__}") from None
    if r.status_code != 200:
        raise ExternalApiError(f"{url} 오류 {r.status_code}: {r.text.replace(k, '***')[:200]}")
    return r.json()


def search_place(query: str, size: int = 5) -> list[dict]:
    """키워드로 장소 찾기. 결과의 x(경도)·y(위도)를 길찾기에 쓴다."""
    return _get(f"{LOCAL}/keyword.json", {"query": query, "size": size})["documents"]


def search_address(query: str) -> list[dict]:
    """주소로 좌표 찾기."""
    return _get(f"{LOCAL}/address.json", {"query": query})["documents"]


def transit_step(properties: dict) -> dict:
    stops = [stop["name"] for stop in properties.get("stops") or [] if stop.get("name")]
    lines = [vehicle["name"] for vehicle in properties.get("vehicles") or [] if vehicle.get("name")]
    seconds = properties.get("time")
    return {
        "mode": properties.get("type"),
        "guidance": properties.get("guidance"),
        "lines": list(dict.fromkeys(lines)),
        "board_at": stops[0] if stops else None,
        "exit_at": stops[-1] if len(stops) > 1 else None,
        "minutes": ceil(seconds / 60) if isinstance(seconds, (int, float)) and seconds > 0 else None,
    }


def transit_route(origin: tuple[float, float], destination: tuple[float, float]) -> dict:
    data = _get("https://dapi.kakao.com/v2/routing/publictraffic", {
        "start_x": origin[0],
        "start_y": origin[1],
        "end_x": destination[0],
        "end_y": destination[1],
    })
    routes = [route for route in data.get("routes", []) if (route.get("properties") or {}).get("totalTime", 0) > 0]
    if not routes:
        raise ExternalApiError("No public transit route returned")
    fastest = min(routes, key=lambda route: route["properties"]["totalTime"])
    summary = fastest["properties"]
    landing = (data.get("properties") or {}).get("landingURL") or ""
    url = urlsplit(landing)
    return {
        "duration_min": ceil(summary["totalTime"] / 60),
        "transfers": summary.get("transfers"),
        "steps": [
            transit_step(step["properties"]) for step in fastest.get("steps") or []
            if step.get("properties")
        ],
        "map_url": landing if url.scheme == "https" and url.netloc == "map.kakao.com" else None,
    }


def car_route(origin: tuple[float, float], destination: tuple[float, float], departure_time: str | None = None) -> dict:
    """자동차 경로 요약. origin/destination 은 (경도, 위도).

    돌려주는 값: {"duration_min": 분, "distance_km": km, "toll": 통행료(원), "taxi": 택시비(원)}
    departure_time("YYYYMMDDHHMM")을 주면 그 시각 교통 예측으로 계산한다(카카오모빌리티 미래 운행 정보는 별도 API).
    """
    params = {"origin": f"{origin[0]},{origin[1]}", "destination": f"{destination[0]},{destination[1]}", "summary": "true"}
    if departure_time:
        params["departure_time"] = departure_time
    route = _get(NAVI, params)["routes"][0]
    if route["result_code"] != 0:
        raise ExternalApiError(f"길찾기 실패: {route['result_msg']}")
    s = route["summary"]
    return {"duration_min": round(s["duration"] / 60), "distance_km": round(s["distance"] / 1000, 1),
            "toll": s.get("fare", {}).get("toll"), "taxi": s.get("fare", {}).get("taxi")}
