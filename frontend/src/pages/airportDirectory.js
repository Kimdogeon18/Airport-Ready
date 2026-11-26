import { airlines } from '../airlines.js'

export function counterAirline(flight) {
  const code = (flight.operating_flight || flight.flight_number || '').trim().slice(0, 2).toUpperCase()
  const known = airlines.find((carrier) => carrier.code === code)
  if (known) return known.name
  return code === flight.flight_number?.slice(0, 2).toUpperCase() ? flight.airline : ''
}

const incheonSite = 'https://www.airport.kr'
const incheonPage = (id) => `${incheonSite}/ap_ko/${id}/subview.do`
const incheonMapIds = { T1: 'P01', T2: 'P03', 탑승동: 'P02' }
const incheonTerminalCodes = { P01: 'T1', P02: '탑승동', P03: 'T2' }
const incheonIndoorMap = (id) => id && `${incheonSite}/geomap/ap_ko/view.do?type=2&alertType=0&tmnlId=${id}#/search`
export const incheonLocationMap = (id) => `${incheonSite}/geomap/ap_ko/view.do?type=1&alertType=0&poiId=${id}`
const incheonTerminals = {
  T1: { name: '제1여객터미널', security: incheonPage(6650), floorPlan: 't1' },
  T2: { name: '제2여객터미널', security: incheonPage(6652), floorPlan: 't2' },
}

function incheonAreaCode(value) {
  const code = String(value ?? '').trim().toUpperCase()
  return Object.hasOwn(incheonTerminalCodes, code) ? incheonTerminalCodes[code] : code
}

export function incheonDepartureTerminal(value) {
  const area = incheonAreaCode(value)
  if (area === '탑승동') return 'T1'
  return Object.hasOwn(incheonTerminals, area) ? area : null
}

function incheonBoardingArea(gate) {
  const match = /^(\d+)[A-Z]?$/i.exec(String(gate ?? '').trim())
  if (!match) return undefined
  const number = Number(match[1])
  if (number >= 1 && number <= 50) return 'T1'
  if (number >= 101 && number <= 132) return '탑승동'
  if (number >= 208 && number <= 290) return 'T2'
}

// 위치 ID는 인천공항 공식 편의·공공시설 안내의 지도 링크를 따른다.
const incheonPlaces = {
  T1: [
    { id: 923, name: '우리은행 환전소', location: '3층 일반구역 · 4번 출국장 근처' },
    { id: 916, name: '하나은행 환전소', location: '3층 일반구역 · 2번 출국장 근처' },
    { id: 473, name: '흡연실', location: '3층 일반구역 · 6~7번 출입구 근처' },
  ],
  T2: [
    { id: 44, name: '우리은행 환전소', location: '3층 일반구역 · B 체크인 카운터 근처' },
    { id: 903, name: '국민은행 환전소', location: '3층 일반구역 · L 체크인 카운터 근처' },
    { id: 458, name: '흡연실', location: '3층 일반구역 · 4~5번 출입구 근처' },
    { id: 152, name: '흡연실', location: '3층 면세구역 · 264번 탑승구 근처' },
  ],
  탑승동: [{ id: 819, name: '흡연실', location: '3층 · 108번 탑승구 근처' }],
}

function kacAirport(name, site, menuId, airportId) {
  return {
    name,
    map: `https://www.airport.co.kr/${site}/cms/frFacCon/facilityMapList.do?listGbn=2&MENU_ID=${menuId}&acd=${airportId}`,
  }
}

const airports = {
  GMP: {
    ...kacAirport('김포국제공항', 'gimpo', 1420, 'A1101'),
    departures: 'https://www.airport.co.kr/gimpo/cms/frCon/index.do?MENU_ID=1010',
    domesticSecurity: 'https://www.airport.co.kr/gimpo/cms/frCon/index.do?MENU_ID=2670',
    checkIn: {
      domestic: {
        location: '국내선 청사',
        checkInLocation: '국내선 청사 2층',
        checkInFloor: '2F',
        checkInGuide: 'https://www.airport.co.kr/gimpo/cms/frCon/index.do?MENU_ID=1100',
      },
      international: {
        checkInLocation: '국제선 청사 2층',
        checkInFloor: '2F',
        checkInGuide: 'https://www.airport.co.kr/gimpo/cms/frCon/index.do?CONTENTS_NO=1&MENU_ID=1100',
      },
    },
  },
  PUS: {
    ...kacAirport('김해국제공항', 'gimhae', 220, 'A1102'),
    departures: 'https://www.airport.co.kr/gimhae/cms/frCon/index.do?MENU_ID=110',
    domesticSecurity: 'https://www.airport.co.kr/gimhae/cms/frCon/index.do?MENU_ID=1030',
    checkIn: {
      domestic: {
        checkInLocation: '국내선 청사 2층',
        checkInFloor: '2F',
        checkInGuide: 'https://www.airport.co.kr/gimhae/cms/frCon/index.do?MENU_ID=130',
      },
      international: {
        checkInLocation: '국제선 청사 2층',
        checkInFloor: '2F',
        checkInGuide: 'https://www.airport.co.kr/gimhae/cms/frCon/index.do?CONTENTS_NO=2&MENU_ID=130',
      },
    },
  },
  CJU: {
    ...kacAirport('제주국제공항', 'jeju', 160, 'A1103'),
    departures: 'https://www.airport.co.kr/jeju/cms/frCon/index.do?MENU_ID=30',
    domesticSecurity: 'https://www.airport.co.kr/jeju/index.do',
    checkIn: {
      domestic: {
        checkInLocation: '국내선 3층 출발장',
        checkInFloor: '3F',
        checkInGuide: 'https://www.airport.co.kr/jeju/cms/frCon/index.do?MENU_ID=50',
      },
      international: {
        checkInLocation: '국제선 3층 출발장',
        checkInFloor: '3F',
        checkInGuide: 'https://www.airport.co.kr/jeju/cms/frCon/index.do?CONTENTS_NO=1&MENU_ID=50',
      },
    },
  },
  TAE: kacAirport('대구국제공항', 'daegu', 200, 'A1104'),
  CJJ: kacAirport('청주국제공항', 'cheongju', 200, 'A1106'),
}

export function airportGuideFor(flight) {
  const code = flight.departure_airport
  if (code !== 'ICN') {
    const airport = airports[code]
    // Older saved itineraries can omit the flight type even when both airports are known.
    const flightType = flight.flight_type || (airport && Object.hasOwn(airports, flight.arrival_airport) ? 'domestic' : undefined)
    return {
      ...airport,
      name: airport?.name || flight.departure_name || code,
      flightType,
      location: flight.terminal || { domestic: '국내선', international: '국제선' }[flightType],
      ...airport?.checkIn?.[flightType],
    }
  }

  const area = incheonAreaCode(flight.terminal)
  const terminal = incheonDepartureTerminal(flight.terminal)
  const terminalGuide = incheonTerminals[terminal]
  const mapId = incheonMapIds[area]
  const boardingArea = incheonBoardingArea(flight.gate) || (mapId ? area : undefined)
  return {
    name: '인천국제공항',
    location: terminalGuide?.name || flight.terminal,
    terminal: terminalGuide ? terminal : undefined,
    map: terminalGuide?.security || incheonPage(886),
    indoorMap: incheonIndoorMap(mapId),
    boardingMap: incheonIndoorMap(incheonMapIds[boardingArea] || mapId),
    boardingLocation: incheonTerminals[boardingArea]?.name || boardingArea,
    places: incheonPlaces[area],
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
