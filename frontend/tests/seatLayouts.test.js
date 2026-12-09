import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { layoutsForFlight, seatLayoutNotice, seatLayoutPreview } from '../src/seats/seatLayouts.js'

const layouts = ['koreanair', 'trinity', 'airpremia'].flatMap((name) =>
  JSON.parse(readFileSync(new URL(`../../data/${name}/${name}_seats.json`, import.meta.url))).layouts
    .map((item) => ({ id: `${name}:${item.seat_layout.layout_version}`, layout: item.seat_layout, title: item.title })),
)
const flight = (aircraft_type, extra = {}) => ({ flight_number: 'KE123', aircraft_type, ...extra })

test('73H matches only the correct 737-800 type', () => {
  const result = layoutsForFlight(layouts, flight('73H', { flight_number: 'TW123' }))
  assert.equal(result.basis, 'aircraft')
  assert.equal(result.layout.layout.aircraft_type, 'B737-800')
})

test('every verified registration points to an existing catalog layout', () => {
  const rows = readFileSync(new URL('../../data/aircraft_registrations.csv', import.meta.url), 'utf8').trim().split(/\r?\n/).slice(1)
  assert.ok(rows.length > 29)
  for (const row of rows) {
    const [registration, airline_code, aircraft_type, layout_version] = row.split(',')
    const result = layoutsForFlight(layouts, flight('777', {
      flight_number: airline_code + '123', aircraft_registration: registration,
      verified_seat_layout: { airline_code, aircraft_type, layout_version },
    }))
    assert.equal(result.basis, 'registration', registration)
    assert.equal(result.layout.layout.layout_version, layout_version, registration)
  }
})

test('generic and unreliable subtype codes never confirm one incomplete candidate', () => {
  const single = layouts.filter(({ layout }) => layout.aircraft_type === 'B787-9' && layout.airline_code === 'KE')
  assert.equal(layoutsForFlight(single, flight('787')).basis, 'candidate')
  const result = layoutsForFlight(layouts, flight('A321'))
  assert.equal(result.basis, 'candidate')
  assert.ok(result.choices.some(({ layout }) => layout.aircraft_type === 'A321neo'))
  assert.ok(result.choices.some(({ layout }) => layout.aircraft_type === 'A321-200'))
})

test('unsupported aircraft never exposes unrelated carrier layouts', () => {
  const result = layoutsForFlight(layouts, flight('GLEX'))
  assert.equal(result.reason, 'unsupported_aircraft')
  assert.deepEqual(result.choices, [])
})

test('incomplete Air Premia catalog cannot silently use the 309-seat map', () => {
  const partial = layouts.filter(({ layout }) => layout.airline_code !== 'YP' || layout.layout_version === '9-309')
  for (const code of ['789', 'B789', '787']) {
    const result = layoutsForFlight(partial, flight(code, { flight_number: 'YP101', aircraft_registration: 'HL9999' }))
    assert.equal(result.reason, 'incomplete_catalog')
    assert.deepEqual(result.choices, [])
  }
})

test('complete Air Premia catalog offers four variants until a tail is verified', () => {
  const result = layoutsForFlight(layouts, flight('789', { flight_number: 'YP101', aircraft_registration: 'HL9999' }))
  assert.equal(result.basis, 'candidate')
  assert.equal(result.choices.length, 4)
  assert.equal(result.reason, 'registration_unmapped')
})

test('unresolved registration notice does not claim successful layout confirmation', () => {
  const value = flight('333', { aircraft_registration: 'HL0000' })
  const match = layoutsForFlight(layouts, value)
  assert.equal(match.reason, 'registration_unmapped')
  assert.match(seatLayoutNotice(match, value), /HL0000.*연결된 좌석 배치 자료가 없어요/)
})

test('a known aircraft with unconfirmed registration opens an example without claiming confirmation', () => {
  const match = layoutsForFlight(layouts, flight('333'))
  const example = seatLayoutPreview(match)
  assert.ok(example)
  assert.equal(example.layout.aircraft_type, 'A330-300')
  assert.equal(match.basis, 'candidate')
  assert.equal(match.layout, undefined)
})

test('verified aircraft must use the confirmed layout rather than a preview', () => {
  const value = flight('333', { aircraft_registration: 'HL7553',
    verified_seat_layout: { airline_code: 'KE', aircraft_type: 'A330-300', layout_version: '300-276' } })
  const match = layoutsForFlight(layouts, value)
  assert.equal(match.basis, 'registration')
  assert.equal(match.layout.layout.layout_version, '300-276')
  assert.equal(seatLayoutPreview(match), undefined)
})

test('generic family codes and missing aircraft never automatically choose an unrelated example', () => {
  for (const code of ['777', 'A321', '', 'GLEX']) {
    assert.equal(seatLayoutPreview(layoutsForFlight(layouts, flight(code))), undefined)
  }
})

test('an unmapped registration only previews a layout in the known aircraft type', () => {
  const match = layoutsForFlight(layouts, flight('333', { aircraft_registration: 'HL0000' }))
  assert.equal(seatLayoutPreview(match)?.layout.aircraft_type, 'A330-300')
  assert.equal(match.basis, 'candidate')
  assert.equal(seatLayoutPreview(null), undefined)
})
