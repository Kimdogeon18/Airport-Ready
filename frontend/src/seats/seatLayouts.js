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
  const { default: layouts } = await import('./seatData.js')
  return layouts
}

function findSeatLayout(layouts, selection) {
  if (!selection) return undefined
  return layouts.find(({ layout }) =>
    layout.airline_code === selection.airline_code
    && layout.aircraft_type === selection.aircraft_type
    && layout.layout_version === selection.layout_version,
  )
}

function commonSeatLayout(choices) {
  const [first, ...otherLayouts] = choices
  const otherRows = otherLayouts.map(({ rows }) => new Set(rows.map((row) => JSON.stringify(row))))
  const rows = []
  const seats = {}

  for (const row of first.rows) {
    const [number, , groups] = row
    const signature = JSON.stringify(row)
    if (!otherRows.every((keys) => keys.has(signature))) continue
    let hasCommonSeats = false
    for (const letter of groups.join('')) {
      const id = number + letter
      const variants = choices.map((layout) => layout.seats[id])
      // Common recommendations only use unrestricted seats with the same row and aisle layout.
      if (variants.some((seat) => !seat || seat[2] !== 0)) continue
      const traits = variants.reduce((flags, seat) => flags & seat[1], variants[0][1])
      seats[id] = [variants[0][0], traits, 0]
      hasCommonSeats = true
    }
    if (hasCommonSeats) rows.push(row)
  }
  if (!rows.some((row) => row[1] === 'Y' || row[1] === 'V')) return null
  return { id: choices.map(({ id }) => id).join('|'), rows, seats }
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
  if (!aircraft) return { airlineCode, basis: null, layout: null }
  // Incheon's 773 feed can disagree with the 777-300ER shown in Korean Air bookings.
  const alias = airlineCode === 'KE' && ['773', 'B773'].includes(aircraft)
    ? ['B777-300', 'B777-300ER']
    : aircraftAliases[aircraft]
  const types = [alias || aircraft].flat().map((type) => type.toUpperCase())
  // Air Premia publishes four 787-9 variants; our catalog only covers the 309-seat version.
  if (airlineCode === 'YP' && types.includes('B787-9')) return { airlineCode, basis: null, layout: null }
  const choices = carrierLayouts.filter(({ layout }) => types.includes(layout.aircraft_type.toUpperCase()))
  if (choices.length === 1) {
    return { airlineCode, basis: 'aircraft', layout: choices[0] }
  }
  const layout = choices.length > 1 ? commonSeatLayout(choices) : null
  return { airlineCode, basis: layout ? 'common' : null, layout }
}
