const storageKey = 'airport-ready-trip'
export const emptyTrip = { flightSearch: null, selectedFlightIndex: null, departurePlan: null, seatChoice: null }

export function readTrip() {
  try {
    const trip = JSON.parse(window.sessionStorage.getItem(storageKey))
    if (Array.isArray(trip?.flightSearch?.flights)) return trip
  } catch {
    // The trip can still be used in memory if browser storage is unavailable.
  }
  return emptyTrip
}

export function writeTrip(trip) {
  try {
    if (trip.flightSearch) {
      window.sessionStorage.setItem(storageKey, JSON.stringify(trip))
    } else {
      window.sessionStorage.removeItem(storageKey)
    }
  } catch {
    // Keep the current trip in memory.
  }
}

export function flightKey(flight, date) {
  if (!flight) return null
  return JSON.stringify([
    date,
    flight.flight_number.replace(/^([A-Z0-9]{2})0+(?=\d)/i, '$1').toUpperCase(),
    flight.departure_airport,
    flight.arrival_airport,
    flight.scheduled_departure,
    flight.terminal,
    flight.operating_flight,
    flight.flight_type,
  ])
}
