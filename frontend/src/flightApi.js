const retryableStatusCodes = new Set([502, 503, 504])

export function flightNumberKey(number) {
  return number.toUpperCase().replace(/^([A-Z0-9]{2})0+(?=\d)/, '$1')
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
