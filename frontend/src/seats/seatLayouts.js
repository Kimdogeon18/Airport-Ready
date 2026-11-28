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
  '738': 'B737-800', B738: 'B737-800',
  '739': ['B737-900', 'B737-900ER'], B739: ['B737-900', 'B737-900ER'],
}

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
  const registered = flight.aircraft_registration && findSeatLayout(carrierLayouts, verified)
  if (registered) return { airlineCode, basis: 'registration', layout: registered }
  const saved = findSeatLayout(carrierLayouts, flight.seat_layout)
  if (saved) return { airlineCode, basis: 'saved', layout: saved }
  if (!aircraft) return { airlineCode, basis: 'manual', choices: carrierLayouts }
  // Incheon's 773 feed can disagree with the 777-300ER shown in Korean Air bookings.
  const alias = airlineCode === 'KE' && ['773', 'B773'].includes(aircraft)
    ? ['B777-300', 'B777-300ER']
    : aircraftAliases[aircraft]
  const types = [alias || aircraft].flat().map((type) => type.toUpperCase())
  const choices = carrierLayouts.filter(({ layout }) => types.includes(layout.aircraft_type.toUpperCase()))
  if (choices.length === 1 && !(airlineCode === 'YP' && types.includes('B787-9'))) {
    return { airlineCode, basis: 'aircraft', layout: choices[0] }
  }
  return { airlineCode, basis: choices.length > 1 ? 'candidate' : 'manual', choices: choices.length ? choices : carrierLayouts }
}
