"""
외부 API 가 모두 동작하는지 한 번에 확인한다 (키는 출력하지 않는다).

    cd backend
    python scripts/check_apis.py
"""
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.external import iiac, kac, kakao  # noqa: E402
from app.external.common import ExternalApiError  # noqa: E402

KST = timezone(timedelta(hours=9))
today = datetime.now(KST).strftime("%Y%m%d")


def sample_dep():
    rows = iiac.departures(airport_code="NRT")
    r = next((x for x in rows if (x.get("aircraftRegNo") or "").startswith("HL")), rows[0])
    one = iiac.departures(flight_id=r["flightId"])
    return (f"나리타행 {len(rows)}편(D-3~D+6) · 예) {r['flightId']} {r['scheduleDatetime']} 게이트 {r.get('gateNumber')} "
            f"기종 {r.get('aircraftSubtype')} 등록 {r.get('aircraftRegNo')} · 편명 검색 {len(one)}건")


def sample_arr():
    return f"나리타발 {len(iiac.arrivals(airport_code='NRT'))}편"


def sample_cong(t):
    rows = iiac.departure_congestion(t)
    return " / ".join(f"{r['gateId']} {r['waitTime']}분·{r['waitLength']}명" for r in rows[:4]) + f" … ({len(rows)}곳)"


def sample_kac_rt():
    rows = kac.realtime_flights(airport_code="GMP", departures=True)
    r = rows[0] if rows else {}
    one = kac.realtime_flights(flight_id=r.get("airFln")) if r else []
    return (f"김포 출발 {len(rows)}편 · 예) {r.get('airFln')} {r.get('boardingKor')}→{r.get('arrivedKor')} {r.get('std')} "
            f"{r.get('rmkKor') or ''} · 편명 검색 {len(one)}건")


def sample_sched(dom):
    rows = kac.schedule(today, dep_airport="GMP", domestic=dom)
    r = rows[0] if rows else {}
    num = r.get("domesticNum") or r.get("internationalNum")
    return f"김포 출발 {len(rows)}개 노선편 · 예) {num}"


def sample_proc():
    return " / ".join(f"{r['IATA_APCD']} {round(r['STY_TCT_AVG_ALL'] / 60)}분" for r in kac.process_time())


def sample_kac_cong():
    return " / ".join(f"{r['IATA_APCD']} 단계 {r['CGDR_ALL_LVL']}" for r in kac.congestion())


def sample_parking():
    rows = kac.parking("GMP")
    return " / ".join(f"{r['parkingAirportCodeName']} {r['parkingCongestion']}({r['parkingCongestionDegree']})" for r in rows[:3])


def sample_route():
    r = kakao.car_route((126.9779692, 37.566535), (126.4505, 37.4491))
    return f"서울시청→인천공항 T1 자동차 {r['duration_min']}분, {r['distance_km']}km"


def sample_place():
    return kakao.search_place("김포공항 국내선", 1)[0]["place_name"]


CHECKS = [
    ("인천공항 운항현황 상세 (출발)", sample_dep),
    ("인천공항 운항현황 상세 (도착)", sample_arr),
    ("인천공항 출국장 혼잡도 T1", lambda: sample_cong(1)),
    ("인천공항 출국장 혼잡도 T2", lambda: sample_cong(2)),
    ("한국공항공사 실시간 운항정보", sample_kac_rt),
    ("한국공항공사 운항 스케줄 (국내선)", lambda: sample_sched(True)),
    ("한국공항공사 운항 스케줄 (국제선)", lambda: sample_sched(False)),
    ("한국공항공사 공항 소요시간", sample_proc),
    ("한국공항공사 공항 혼잡도", sample_kac_cong),
    ("한국공항공사 주차장 혼잡도 (김포)", sample_parking),
    ("카카오 자동차 길찾기", sample_route),
    ("카카오 장소 검색", sample_place),
]

if __name__ == "__main__":
    ok = 0
    for name, fn in CHECKS:
        try:
            print(f"[OK]   {name}: {fn()}")
            ok += 1
        except (ExternalApiError, KeyError, IndexError) as e:
            print(f"[실패] {name}: {e}")
    print(f"\n{ok}/{len(CHECKS)} 동작")
