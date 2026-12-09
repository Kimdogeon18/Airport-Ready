import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { recommendTop3, fetchReasons } from '../src/seats/aiRecommend.js'
import { seatFeatures } from '../src/seats/seatScoring.js'
import { partySeatMatches } from '../../viewer/party.js'

const data = JSON.parse(readFileSync(new URL('../../viewer/seat-data.js', import.meta.url), 'utf8')
  .replace(/^window\.SEAT_DATA\s*=\s*/, '').replace(/;\s*$/, ''))
const layout = data.layouts.find((item) => item.layout.aircraft_type === 'B787-9' && item.layout.airline_code === 'KE')
const options = { layout, cabin: 'Y', pattern: [2], requests: [['window'], []], location: { sameDeck: true } }

test('code ranks synchronously and preserves passenger conditions', () => {
  const result = recommendTop3(options)
  assert.ok(result.candidates.length > 0 && result.candidates.length <= 3)
  assert.equal(typeof result.then, 'undefined')
  for (const candidate of result.candidates) {
    assert.equal(candidate.seats.length, 2)
    assert.equal(new Set(candidate.seats).size, 2)
    assert.ok(partySeatMatches(layout.seats[candidate.seats[0]], 'window'))
  }
})

test('near-lavatory condition and avoidance apply together', () => {
  const result = recommendTop3({ ...options, pattern: [1], requests: [['nearLavatory']], avoid: ['middle', 'loud'] })
  assert.ok(result.candidates.length > 0)
  const features = seatFeatures(layout)
  for (const { seats: [id] } of result.candidates) {
    assert.ok(partySeatMatches(layout.seats[id], 'nearLavatory'))
    assert.equal(features.get(id).middle, false)
    assert.equal(features.get(id).loud, false)
  }
})

test('AI reasons cannot reorder code ranks or add unknown candidates', async (t) => {
  const top = recommendTop3(options).candidates
  const before = top.map((item) => item.seats.join())
  t.mock.method(globalThis, 'fetch', async (url) => ({ ok: true, json: async () =>
    url.endsWith('/config') ? { configured: true } : { picks: [null,
      { index: 99, reason: 'invalid' }, { index: 1, reason: 'second' }, { index: 0, reason: 'first' }] } }))
  const reasons = await fetchReasons({ layout, top, requests: options.requests })
  assert.deepEqual(reasons, ['first', 'second'])
  assert.deepEqual(top.map((item) => item.seats.join()), before)
})

test('missing AI configuration skips the paid request and keeps local recommendations', async (t) => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    return { ok: true, json: async () => ({ configured: false }) }
  })
  const top = recommendTop3(options).candidates
  assert.deepEqual(await fetchReasons({ layout, top, requests: options.requests }), [])
  assert.equal(calls, 1)
  assert.ok(top.length > 0)
})
