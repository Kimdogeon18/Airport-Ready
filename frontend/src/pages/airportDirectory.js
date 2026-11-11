const incheonSite = 'https://www.airport.kr'
const incheonPage = (id) => `${incheonSite}/ap_ko/${id}/subview.do`
const incheonMapIds = { T1: 'P01', T2: 'P03', 탑승동: 'P02' }
const incheonTerminals = {
  T1: { name: '제1여객터미널', security: incheonPage(6650), floorPlan: 't1' },
  T2: { name: '제2여객터미널', security: incheonPage(6652), floorPlan: 't2' },
}

// 인천공항 공식 편의·공공시설 안내 중 보안검색 전 이용 가능한 환전소.
const incheonExchange = {
  T1: [
    { name: '우리은행 환전소', location: '3층 일반구역 · 4번 출국장 근처' },
    { name: '하나은행 환전소', location: '3층 일반구역 · 2번 출국장 근처' },
  ],
  T2: [
    { name: '우리은행 환전소', location: '3층 일반구역 · B 체크인 카운터 근처' },
    { name: '국민은행 환전소', location: '3층 일반구역 · L 체크인 카운터 근처' },
  ],
}

function kacAirport(name, site, menuId, airportId) {
  return {
    name,
    map: `https://www.airport.co.kr/${site}/cms/frFacCon/facilityMapList.do?listGbn=2&MENU_ID=${menuId}&acd=${airportId}`,
  }
}

const airports = {
  GMP: kacAirport('김포국제공항', 'gimpo', 1420, 'A1101'),
  PUS: kacAirport('김해국제공항', 'gimhae', 220, 'A1102'),
  CJU: kacAirport('제주국제공항', 'jeju', 160, 'A1103'),
  TAE: kacAirport('대구국제공항', 'daegu', 200, 'A1104'),
  CJJ: kacAirport('청주국제공항', 'cheongju', 200, 'A1106'),
}

export function airportGuideFor(flight) {
  const code = flight.departure_airport
  const flightType = { domestic: '국내선', international: '국제선' }[flight.flight_type]
  if (code !== 'ICN') {
    return {
      ...airports[code],
      name: airports[code]?.name || flight.departure_name || code,
      location: flight.terminal || flightType,
    }
  }

  const terminal = flight.terminal === '탑승동' ? 'T1' : flight.terminal
  const terminalGuide = incheonTerminals[terminal]
  const mapId = incheonMapIds[flight.terminal]
  return {
    name: '인천국제공항',
    location: terminalGuide?.name || flight.terminal,
    terminal: terminalGuide ? terminal : undefined,
    map: terminalGuide?.security || incheonPage(886),
    indoorMap: `${incheonSite}/geomap/ap_ko/view.do?type=2&alertType=0&tmnlId=${mapId || 'P01'}#/search`,
    exchangeOffices: incheonExchange[flight.terminal],
    floorPlan: terminalGuide && `${incheonSite}/sites/fnctView/images/func/img_bg_traffic_${terminalGuide.floorPlan}.jpg`,
    security: terminalGuide?.security,
    facilities: incheonPage(1008),
    gate: incheonPage(886),
    'check-in': incheonPage(894),
  }
}

export function airportAssignments(flight) {
  return { 'check-in': flight?.check_in, gate: flight?.gate }
}
