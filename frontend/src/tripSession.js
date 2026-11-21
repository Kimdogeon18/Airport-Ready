import { operatingFlightNumber } from './seats/seatLayouts.js'

const storageKey = 'airport-ready-trip'
const emptyTrip = { flightSearch: null, selectedFlightIndex: null, departurePlan: null }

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
    window.sessionStorage.setItem(storageKey, JSON.stringify(trip))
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
  ])
}
export function seatLayoutKey(flight, date) {
  if (!flight) return null
  return JSON.stringify([
    flightKey(flight, date), operatingFlightNumber(flight).toUpperCase(),
    flight.aircraft_type ?? '', flight.aircraft_registration ?? '',
  ])
}
