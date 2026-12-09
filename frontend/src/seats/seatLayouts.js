import { api } from '../alerts/api.js'
import { TRAITS, RESTRICTIONS } from '../../../viewer/seatTraits.js'

const aircraftAliases = {
  '77W': 'B777-300ER', B77W: 'B777-300ER',
  '773': 'B777-300', B773: 'B777-300',
  '772': 'B777-200ER', '77E': 'B777-200ER', B772: 'B777-200ER',
  '789': 'B787-9', B789: 'B787-9',
  '78X': 'B787-10', '781': 'B787-10', B78X: 'B787-10',
  '74H': 'B747-8I', '748': 'B747-8I', B748: 'B747-8I',
  '388': 'A380-800', '380': 'A380-800', A388: 'A380-800',
  '359': 'A350-900', A359: 'A350-900',
  '333': 'A330-300', A333: 'A330-300',
  '332': 'A330-200', A332: 'A330-200',
  '339': 'A330-900', A339: 'A330-900',
  '32Q': 'A321neo', A21N: 'A321neo',
  '321': 'A321-200', A321: 'A321-200',
  '223': 'A220-300', BCS3: 'A220-300',
  '7M8': 'B737-8', B38M: 'B737-8',
  '738': 'B737-800', '73H': 'B737-800', B738: 'B737-800',
  '739': ['B737-900', 'B737-900ER'], B739: ['B737-900', 'B737-900ER'],
  '73J': ['B737-900', 'B737-900ER'],
  '777': ['B777-200ER', 'B777-300', 'B777-300ER'], B777: ['B777-200ER', 'B777-300', 'B777-300ER'],
  '787': ['B787-8', 'B787-9', 'B787-10'], B787: ['B787-8', 'B787-9', 'B787-10'],
  '330': ['A330-200', 'A330-300', 'A330-900'], A330: ['A330-200', 'A330-300', 'A330-900'],
  A321NEO: 'A321neo', 'A321-NEO': 'A321neo',
}

const genericAircraft = new Set(['777', 'B777', '787', 'B787', '330', 'A330'])

export async function loadSeatLayouts() {
  const catalog = await api('/api/seat-layouts')
  return catalog.map((layout) => ({ id: String(layout.layout_id), layout, title: layout.display_name }))
}

function flags(values, names) {
  return names.reduce((mask, name, bit) => values?.[name] ? mask | (1 << bit) : mask, 0)
}

export async function loadSeatLayout(id, signal) {
  const data = await api('/api/seat-layouts/' + encodeURIComponent(id), { signal })
  const seats = Object.fromEntries(Object.entries(data.seats).map(([number, { zone, traits, restrictions }]) => [
    number, [['front', 'middle', 'back'].indexOf(zone), flags(traits, TRAITS), flags(restrictions, RESTRICTIONS),
      traits.lavatory_score, traits.exit_door_score, traits.lavatory_rows, traits.exit_door_rows,
      traits.engine_quiet_score, traits.engine_rows],
  ]))
  return {
    id: String(data.layout_id), airline: data.airline_name, title: data.display_name, seats,
    rows: data.rows.map(({ row, cabin_class, groups, deck }) => [row, cabin_class, groups, deck]),
    facilities: data.facilities.map(({ type, after_row, before_row, side, deck }) =>
      [type, after_row, before_row, side, deck]),
  }
}

function findSeatLayout(layouts, selection) {
  if (!selection) return undefined
  return layouts.find(({ layout }) =>
    layout.airline_code === selection.airline_code
    && layout.aircraft_type === selection.aircraft_type
    && layout.layout_version === selection.layout_version,
  )
}

export function layoutsForFlight(layouts, flight) {
  const operatingNumber = String(flight.operating_flight ?? '').replace(/\s+/g, '').toUpperCase()
  const flightNumber = /^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(operatingNumber) ? operatingNumber : flight.flight_number
  const airlineCode = flightNumber.trim().slice(0, 2).toUpperCase()
  const aircraft = String(flight.aircraft_type ?? '').trim().toUpperCase()
  const verified = flight.verified_seat_layout
  const carrierLayouts = layouts.filter(({ layout }) => layout.airline_code === airlineCode)
  if (!carrierLayouts.length) return { airlineCode, basis: 'manual', reason: 'unsupported_carrier', choices: [] }
  const registered = flight.aircraft_registration && findSeatLayout(carrierLayouts, verified)
  if (registered) return { airlineCode, basis: 'registration', layout: registered }
  const saved = findSeatLayout(carrierLayouts, flight.seat_layout)
  if (saved) return { airlineCode, basis: 'saved', layout: saved }
  if (!aircraft) return { airlineCode, basis: 'manual', reason: 'missing_aircraft', choices: carrierLayouts }
  // Incheon's 773 feed can disagree with the 777-300ER shown in Korean Air bookings.
  const alias = airlineCode === 'KE' && ['773', 'B773'].includes(aircraft)
    ? ['B777-300', 'B777-300ER']
    : airlineCode === 'KE' && ['321', 'A321'].includes(aircraft)
      ? ['A321-200', 'A321neo']
    : aircraftAliases[aircraft]
  const types = [alias || aircraft].flat().map((type) => type.toUpperCase())
  const choices = carrierLayouts.filter(({ layout }) => types.includes(layout.aircraft_type.toUpperCase()))
  const airPremiaComplete = ['9-309', '9-320', '9-326', '9-344'].every((version) =>
    choices.some(({ layout }) => layout.layout_version === version),
  )
  if (airlineCode === 'YP' && types.includes('B787-9') && !airPremiaComplete) {
    return { airlineCode, basis: 'manual', reason: 'incomplete_catalog', choices: [] }
  }
  if (!choices.length) return { airlineCode, basis: 'manual', reason: 'unsupported_aircraft', choices: [] }
  const ambiguous = genericAircraft.has(aircraft)
    || airlineCode === 'KE' && ['321', 'A321', '773', 'B773'].includes(aircraft)
  if (choices.length === 1 && !ambiguous) {
    return { airlineCode, basis: 'aircraft', layout: choices[0] }
  }
  return { airlineCode, basis: 'candidate', reason: ambiguous ? 'generic_aircraft'
    : flight.aircraft_registration ? 'registration_unmapped' : 'registration_missing', choices }
}

// 기종까지 확인된 경우에만 같은 기종의 첫 후보를 예시로 보여 준다.
// 실제 배치 확정 여부(basis)는 바꾸지 않는다.
export function seatLayoutPreview(match) {
  if (match?.basis !== 'candidate'
    || !['registration_missing', 'registration_unmapped'].includes(match.reason)) return undefined
  const choices = match.choices ?? []
  const types = new Set(choices.map((item) => item.layout.aircraft_type))
  return choices.length && types.size === 1 ? choices[0] : undefined
}

export function seatLayoutNotice(match, flight) {
  if (match.basis === 'registration') return `기체 등록번호로 좌석 배치를 확인했어요. ${match.layout.title}`
  if (match.basis === 'saved') return `저장한 좌석 배치를 불러왔어요. ${match.layout.title}`
  if (match.basis === 'aircraft') return `기종 기준 좌석 배치를 연결했어요. ${match.layout.title}`
  const messages = {
    unsupported_carrier: '이 항공사의 좌석 배치 자료는 아직 지원하지 않아요.',
    unsupported_aircraft: '조회된 기종에 맞는 좌석 배치 자료가 없어요. 항공사 예약 상세에서 좌석을 확인해 주세요.',
    incomplete_catalog: '이 항공사의 해당 기종은 좌석 배치가 여러 종류여서 현재 자료로는 배치를 확정할 수 없어요. 항공사 예약 상세에서 확인해 주세요.',
    generic_aircraft: '기종 계열만 제공되어 세부 형식을 확인하지 못했어요. 항공사 예약 내역과 일치하는 후보를 선택해 주세요.',
    registration_unmapped: `기체 등록번호 ${flight.aircraft_registration}을 확인했지만 연결된 좌석 배치 자료가 없어요. 항공사 예약 내역과 일치하는 후보를 선택해 주세요.`,
    registration_missing: '기종은 확인했지만 기체 등록번호가 아직 제공되지 않아 좌석 배치를 확정하지 못했어요. 운항 정보를 다시 확인하거나 항공사 예약 내역과 일치하는 후보를 선택해 주세요.',
  }
  return messages[match.reason] || ''
}
