export async function fetchFlights(number, date, signal) {
  const query = new URLSearchParams({ flight_number: number, departure_date: date })
  const response = await fetch('/api/flights?' + query, { signal, cache: 'no-store' })
  if (!response.ok) return { status: response.status }
  const data = await response.json()
  if (!Array.isArray(data.flights)) throw new Error('Invalid flight response')
  return { data }
}
