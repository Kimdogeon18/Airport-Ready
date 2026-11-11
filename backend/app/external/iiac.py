"""
인천국제공항공사 API (키: DATA_GO_KR_KEY_IIAC)

| 함수 | API | 주소 |
|---|---|---|
| departures / arrivals | 항공기 운항 현황 상세 조회 (D-3 ~ D+6) | B551177/statusOfAllFltDeOdp/getFltDeparturesDeOdp, getFltArrivalsDeOdp |
| departure_congestion(terminal=1) | 출국장 혼잡도 T1 (1분 주기) | B551177/statusOfDepartureCongestion/getDepartureCongestion |
| departure_congestion(terminal=2) | 출국장 혼잡도 T2 | B551177/statusOfDepartureCongestionT2/getDepartureCongestionT2 |

운항편 항목: fid, flightId(편명), airline, airport(상대 공항), airportCode, scheduleDatetime·estimatedDatetime(YYYYMMDDHHMM),
chkinRange(체크인 카운터), gateNumber, terminalId(P01=T1, P02=탑승동, P03=T2), remark(출발·지연·결항 등), codeshare(Master/Slave),
masterFlightId, aircraftSubtype(ICAO 기종 코드, 예 738·77W), aircraftRegNo(등록번호, 예 HL8247), carousel·exitNumber(도착편)
→ aircraftRegNo 로 좌석 배치(seat_layouts)를 찾을 수 있다.

혼잡도 항목: gateId(예 DG1_E = 1번 출국장 동편), terminalId, waitTime(분), waitLength(대기 인원), occurtime(YYYYMMDDHHMMSS)
"""
from .common import all_pages, data_go_kr, items

KEY = "DATA_GO_KR_KEY_IIAC"
BASE = "https://apis.data.go.kr/B551177"
TERMINAL = {"P01": "T1", "P02": "탑승동", "P03": "T2"}


def _flights(op: str, flight_id: str | None, airport_code: str | None, max_pages: int) -> list[dict]:
    # 서버 필터: flightId(편명), airportCode(상대 공항). 2026-11-06 호출로 확인(문서에는 없음).
    # 필터 없이 부르면 D-3~D+6 전체 약 11,000편이라 페이지가 많으니 꼭 필요할 때만 쓴다.
    params = {}
    if flight_id:
        params["flightId"] = flight_id.replace(" ", "").upper()
    if airport_code:
        params["airportCode"] = airport_code.upper()
    return all_pages(f"{BASE}/statusOfAllFltDeOdp/{op}", KEY, params, max_pages=max_pages)


def departures(flight_id: str | None = None, airport_code: str | None = None, max_pages: int = 30) -> list[dict]:
    """인천 출발편(D-3~D+6, 날짜별로 여러 건). flight_id 예: "KE081", airport_code 는 도착지 IATA(예: "JFK")."""
    return _flights("getFltDeparturesDeOdp", flight_id, airport_code, max_pages)


def arrivals(flight_id: str | None = None, airport_code: str | None = None, max_pages: int = 30) -> list[dict]:
    """인천 도착편. airport_code 는 출발지 IATA."""
    return _flights("getFltArrivalsDeOdp", flight_id, airport_code, max_pages)


def departure_congestion(terminal: int = 1) -> list[dict]:
    """출국장별 대기 시간(분)·대기 인원. terminal 1 또는 2."""
    if terminal == 1:
        body = data_go_kr(f"{BASE}/statusOfDepartureCongestion/getDepartureCongestion", KEY, {"terminalId": "P01"})
    else:
        body = data_go_kr(f"{BASE}/statusOfDepartureCongestionT2/getDepartureCongestionT2", KEY)
    return items(body)
