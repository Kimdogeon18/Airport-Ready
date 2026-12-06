import assert from 'node:assert/strict'
import { notificationHref, notificationIdFromHash, notificationLoginHref, notificationReturnHash, restoreNotification } from '../src/notificationNavigation.js'

const href = notificationHref(42)
assert.equal(notificationIdFromHash(href), 42)
assert.equal(notificationReturnHash(notificationLoginHref(42)), href)
for (const hash of ['#notification?notification_id=-1', '#notification?notification_id=0', '#notification?notification_id=x', '#notification?notification_id=9007199254740992', '#home?notification_id=1']) {
  assert.equal(notificationIdFromHash(hash), null)
}
for (const next of ['https://evil.example', '//evil.example', '/#seats', '/#notification?notification_id=-1', 'javascript:alert(1)']) {
  assert.equal(notificationReturnHash('#login?next=' + encodeURIComponent(next)), null)
}

const saved = {
  trip_id: 7, flight_number: 'KE2129', flight_date: '2026-12-06', departure_at: '2026-12-06T01:30:00Z',
  departure_airport: 'PUS', arrival_airport: 'NRT', gate: '23', aircraft_type: 'B737-900',
  seat_layout: { airline_code: 'KE', aircraft_type: 'B737-900', layout_version: 'test' },
}
const context = { notification_id: 42, notification_type: 'departure', page: 'departure', trip: saved, body: '권장 출발 08:00' }
const unavailable = async () => { throw new Error('provider unavailable') }
const fallback = await restoreNotification(context, undefined, unavailable)
assert.equal(fallback.flightSearch.flights.length, 1)
assert.equal(fallback.flightSearch.flights[0].scheduled_departure, '10:30')
assert.equal(fallback.flightSearch.flights[0].source, 'saved')
assert.equal(fallback.flightSearch.flightNumber, 'KE2129')
assert.equal(fallback.selectedFlightIndex, 0)
assert.equal(fallback.departurePlan, null)
assert.equal(fallback.notificationContext.body, '권장 출발 08:00')

const differentRoute = { flight_number: 'KE2129', departure_airport: 'ICN', arrival_airport: 'NRT', scheduled_departure: '10:30' }
const changed = { ...differentRoute, departure_airport: 'PUS', scheduled_departure: '11:00', aircraft_type: 'A330-300', gate: '41', source: 'realtime' }
const refreshed = await restoreNotification(context, undefined, async () => ({ data: { flights: [differentRoute, changed] } }))
assert.deepEqual(refreshed.flightSearch.flights, [changed])
assert.equal(refreshed.flightSearch.flights[0].seat_layout, undefined, 'Never carry an old layout onto a changed aircraft')

const ambiguous = await restoreNotification(context, undefined, async () => ({ data: { flights: [changed, { ...changed, scheduled_departure: '12:00' }] } }))
assert.equal(ambiguous.flightSearch.flights[0].source, 'saved', 'Ambiguous live services cannot replace this saved flight')

const controller = new AbortController()
const aborted = restoreNotification(context, controller.signal, async (_number, _date, signal) => new Promise((_resolve, reject) => {
  signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
}))
controller.abort()
await assert.rejects(aborted, { name: 'AbortError' })
await assert.rejects(() => restoreNotification({ ...context, page: '//evil.example' }, undefined, unavailable))
console.log('Notification navigation: route IDs, login return, saved trip, live refresh, aircraft change, ambiguity and cancellation passed.')
