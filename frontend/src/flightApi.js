const retryableStatusCodes = new Set([502, 503, 504])

export function flightAvailabilityNotice(flight) {
  if (!['incheon', 'realtime'].includes(flight?.source)) return ''
  const missing = [!flight.aircraft_registration && '기체 등록번호', !flight.gate && '탑승구'].filter(Boolean)
  return missing.length
    ? `운항 정보 제공처에서 ${missing.join('와 ')} 정보를 제공하지 않았어요. 출발 전 운항 정보를 다시 확인해 주세요.`
    : ''
}

export function flightNumberKey(number) {
  return number.toUpperCase().replace(/^([A-Z0-9]{2})0+(?=\d)/, '$1')
}

export function matchingFlight(flights, original) {
  const matches = flights.filter((candidate) =>
    flightNumberKey(candidate.flight_number) === flightNumberKey(original.flight_number)
    && candidate.departure_airport === original.departure_airport
    && candidate.arrival_airport === original.arrival_airport
    && candidate.scheduled_departure === original.scheduled_departure,
  )
  return matches.length === 1 ? matches[0] : null
}

export async function fetchFlights(number, date, signal) {
  const query = new URLSearchParams({ flight_number: number, departure_date: date })
  const request = () => fetch('/api/flights?' + query, { signal, cache: 'no-store' })
  let response = await request()
  if (retryableStatusCodes.has(response.status)) {
    await new Promise((resolve) => setTimeout(resolve, 600))
    signal?.throwIfAborted()
    response = await request()
  }
  if (!response.ok) return { status: response.status }
  const data = await response.json()
  if (!Array.isArray(data.flights)) throw new Error('Invalid flight response')
  return { data }
}
