import { fetchFlights, flightNumberKey } from './flightApi.js'

const destinations = new Set(['result', 'departure', 'seats'])
const clock = new Intl.DateTimeFormat('ko-KR', {
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Seoul',
})

export function notificationIdFromHash(hash) {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?')
  if (path !== 'notification') return null
  const value = new URLSearchParams(query).get('notification_id')
  const id = /^\d+$/.test(value ?? '') ? Number(value) : NaN
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

export function notificationHref(id) {
  return Number.isSafeInteger(id) && id > 0 ? `#notification?notification_id=${id}` : '#inbox'
}

export function notificationLoginHref(id) {
  return `#login?next=${encodeURIComponent('/' + notificationHref(id))}`
}

export function notificationReturnHash(hash) {
  const query = hash.slice(hash.indexOf('?') + 1)
  const next = new URLSearchParams(query).get('next')
  if (!next?.startsWith('/#notification?')) return null
  const id = notificationIdFromHash(next.slice(1))
  return id === null ? null : notificationHref(id)
}

function storedFlight(trip) {
  return {
    flight_number: trip.flight_number,
    departure_airport: trip.departure_airport,
    arrival_airport: trip.arrival_airport,
    scheduled_departure: trip.departure_at ? clock.format(new Date(trip.departure_at)) : null,
    terminal: trip.terminal, gate: trip.gate,
    aircraft_type: trip.aircraft_type, aircraft_registration: trip.aircraft_registration,
    seat_layout: trip.seat_layout, status: trip.flight_status,
    source: 'saved',
  }
}

export async function restoreNotification(context, signal, lookup = fetchFlights) {
  signal?.throwIfAborted()
  const { trip } = context
  if (!trip?.flight_number || !trip.flight_date || !destinations.has(context.page)) {
    throw new Error('알림에 연결된 항공편 정보를 확인하지 못했어요.')
  }
  let flight = storedFlight(trip)
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  const timeout = setTimeout(abort, 4000)
  try {
    const { data } = await lookup(trip.flight_number, trip.flight_date, controller.signal)
    const matches = (data?.flights ?? []).filter((item) => (
      flightNumberKey(item.flight_number) === flightNumberKey(trip.flight_number)
      && (!trip.departure_airport || item.departure_airport === trip.departure_airport)
      && (!trip.arrival_airport || item.arrival_airport === trip.arrival_airport)
    ))
    const sameTime = matches.filter((item) => item.scheduled_departure === flight.scheduled_departure)
    const latest = sameTime.length === 1 ? sameTime[0] : matches.length === 1 ? matches[0] : null
    if (latest) flight = latest
  } catch (error) {
    if (signal?.aborted) throw error
    // Past flights and provider outages still open the saved trip, never another trip in this browser.
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', abort)
  }
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  return {
    flightSearch: { flightNumber: trip.flight_number, departure_date: trip.flight_date, flights: [flight] },
    selectedFlightIndex: 0,
    departurePlan: null,
    notificationContext: {
      id: context.notification_id, page: context.page, type: context.notification_type,
      title: context.title, body: context.body,
    },
  }
}
