"""
외부 API 연동 (담당: 이윤성). 2026-11-06 실제 키로 호출해서 주소·항목 이름을 확인했다.

    from app.external import iiac, kac, kakao
    iiac.departures(flight_id="KE081")        # 인천공항 출발편 (게이트·기종·등록번호 포함)
    kac.process_time()                        # 김포·김해·제주·대구·청주 구간별 소요시간
    kakao.car_route((126.97, 37.56), (126.45, 37.44))   # 자동차 소요시간

키는 backend/.env 의 API_ENV_FILE 이 가리키는 파일(없으면 .env)에서 읽는다.
"""
