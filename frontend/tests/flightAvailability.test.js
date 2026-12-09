import test from 'node:test'
import assert from 'node:assert/strict'
import { flightAvailabilityNotice } from '../src/flightApi.js'

test('missing live provider fields are explained without calling them an OCR failure', () => {
  const notice = flightAvailabilityNotice({ source: 'incheon', aircraft_type: '333' })
  assert.match(notice, /기체 등록번호와 탑승구.*제공하지 않았어요/)
  assert.doesNotMatch(notice, /OCR|24시간/)
})

test('complete flight details produce no missing-data notice', () => {
  assert.equal(flightAvailabilityNotice({ source: 'incheon', aircraft_registration: 'HL7553', gate: '231' }), '')
  assert.match(flightAvailabilityNotice({ source: 'realtime', gate: '5' }), /기체 등록번호/)
  assert.doesNotMatch(flightAvailabilityNotice({ source: 'realtime', gate: '5' }), /와 탑승구/)
})

test('schedule and saved flight notices keep their existing separate handling', () => {
  assert.equal(flightAvailabilityNotice({ source: 'schedule' }), '')
  assert.equal(flightAvailabilityNotice({ source: 'saved' }), '')
})
