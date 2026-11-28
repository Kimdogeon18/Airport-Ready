"""
한국공항공사 API (김포·김해·제주·대구·청주 등 인천 외 공항, 키: DATA_GO_KR_KEY_KAC). 모두 B551178 게이트웨이.

| 함수 | API | 주소 |
|---|---|---|
| realtime_flights | 실시간 항공기 운항정보 | B551178/flight-search/info |
| schedule(domestic=True/False) | 항공기 운항 스케줄 (정기편 시간표, 실시간 아님) | B551178/flight-schedule/dom, /int |
| process_time | 공항 소요시간 (국내선 구간별) | B551178/airport-process-time/v1 |
| congestion | 공항 혼잡도 (국내선 구간별) | B551178/airport-congestion/v1 |
| parking | 전국공항 주차장 혼잡도 | B551178/parking-congestion/info |

실시간 운항: boardingKor/Eng(출발), arrivedKor/Eng(도착), airlineKorean, airFln(편명), std·etd(예정·변경 HHMM), io(O=출발, I=도착),
line(국내/국제), gate, rmkKor(출발·지연·결항 등), airport(조회 공항 IATA), city(상대 공항 IATA)
국내선 스케줄: domesticNum(편명), startcityCode→arrivalcityCode, domesticStartTime·domesticArrivalTime(HHMM),
domesticStdate~domesticEddate(운항 기간), domesticMon~domesticSun(Y/N)
국제선 스케줄: internationalNum, airportCode(국내 공항), cityCode(상대), internationalIoType(OUT/IN), internationalTime,
internationalStdate~internationalEddate, internationalMon~internationalSun
소요시간: IATA_APCD, PRC_HR(기준 시각), STY_TCT_AVG_ALL·A·B·C·D(평균 소요 '초', 전체·구간별), OPR_STS_CD
혼잡도: IATA_APCD, PRC_HR, CGDR_ALL_LVL·A·B·C(혼잡 단계)
주차장: airportKor, parkingAirportCodeName(주차장 이름), parkingCongestion(원활·혼잡 등), parkingCongestionDegree("69.02%"),
parkingOccupiedSpace, parkingTotalSpace, sysGetdate·sysGettime
"""
from .common import all_pages, data_go_kr, items

KEY = "DATA_GO_KR_KEY_KAC"
AIRCRAFT_KEY = "DATA_GO_KR_KEY_KAC_AIRCRAFT"
BASE = "https://apis.data.go.kr/B551178"
V2_SECURITY_AIRPORTS = {"PUS", "TAE", "CJJ"}


def realtime_flights(flight_id: str | None = None, airport_code: str | None = None,
                     departures: bool | None = None, domestic: bool | None = None) -> list[dict]:
    """오늘 실시간 운항편(인천 제외 전국 공항).

    서버 필터(2026-11-06 호출로 확인): schFln(편명, 예 "KE1201"), schAirCode(조회 공항, 예 "GMP"),
    schIOType(O 출발 / I 도착), schLineType(D 국내 / I 국제). 한 편명이 출발·도착 공항에서 각각 1건씩 나온다.
    """
    params = {}
    if flight_id:
        params["schFln"] = flight_id.replace(" ", "").upper()
    if airport_code:
        params["schAirCode"] = airport_code.upper()
    if departures is not None:
        params["schIOType"] = "O" if departures else "I"
    if domestic is not None:
        params["schLineType"] = "D" if domestic else "I"
    return all_pages(f"{BASE}/flight-search/info", KEY, params)


def aircraft_status(day: str, flight_id: str, airport_code: str) -> list[dict]:
    """해당 날짜와 공항의 실시간 기종·기체 등록번호를 조회한다."""
    return all_pages(f"{BASE}/flight-aircraft-status/info", AIRCRAFT_KEY, {
        "schStTime": day + "0000",
        "schEdTime": day + "2359",
        "schFln": flight_id,
        "schAirCode": airport_code,
    })


def schedule(date: str, dep_airport: str | None = None, arr_airport: str | None = None,
             flight_num: str | None = None, domestic: bool = True) -> list[dict]:
    """정기편 시간표. date 는 "YYYYMMDD"."""
    params = {"schDate": date}
    if dep_airport:
        params["schDeptCityCode"] = dep_airport
    if arr_airport:
        params["schArrvCityCode"] = arr_airport
    if flight_num:
        params["schFlightNum"] = flight_num
    return all_pages(f"{BASE}/flight-schedule/{'dom' if domestic else 'int'}", KEY, params)


def process_time(airport_code: str | None = None) -> list[dict]:
    """국내선 구간별 평균 소요시간(초). airport_code 로 거른다(예: "GMP")."""
    version = "v2" if (airport_code or "").upper() in V2_SECURITY_AIRPORTS else "v1"
    rows = items(data_go_kr(f"{BASE}/airport-process-time/{version}", KEY))
    return [r for r in rows if not airport_code or r.get("IATA_APCD") == airport_code.upper()]


def congestion(airport_code: str | None = None) -> list[dict]:
    """국내선 구간별 혼잡 단계."""
    version = "v2" if (airport_code or "").upper() in V2_SECURITY_AIRPORTS else "v1"
    rows = items(data_go_kr(f"{BASE}/airport-congestion/{version}", KEY))
    return [r for r in rows if not airport_code or r.get("IATA_APCD") == airport_code.upper()]


def parking(airport_code: str | None = None) -> list[dict]:
    """주차장별 혼잡도. airport_code 예: "GMP", "CJU"."""
    params = {"schAirportCode": airport_code.upper()} if airport_code else {}
    return all_pages(f"{BASE}/parking-congestion/info", KEY, params)
