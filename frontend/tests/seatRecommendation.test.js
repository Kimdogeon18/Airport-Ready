import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { recommendTop3, fetchReasons, USE_AI } from '../src/seats/aiRecommend.js'
import { seatFeatures } from '../src/seats/seatScoring.js'
import { partySeatMatches } from '../../viewer/party.js'
import { describeCandidate } from '../src/seats/seatReason.js'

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
  const reasons = await fetchReasons({ layout, top, requests: options.requests, enabled: true })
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
  assert.deepEqual(await fetchReasons({ layout, top, requests: options.requests, enabled: true }), [])
  assert.equal(calls, 1)
  assert.ok(top.length > 0)
})

test('explicitly disabled AI never makes a network call and each recommendation has a factual description', async (t) => {
  assert.equal(USE_AI, true)
  t.mock.method(globalThis, 'fetch', async () => assert.fail('AI is paused'))
  const top = recommendTop3(options).candidates
  assert.deepEqual(await fetchReasons({ layout, top, requests: options.requests, enabled: false }), [])
  for (const candidate of top) {
    assert.match(describeCandidate(layout, candidate), /창가|통로|가운데/)
    assert.ok(candidate.area)
  }
})

test('an AI authentication failure is reported while code recommendations remain intact', async (t) => {
  const messages = []
  t.mock.method(globalThis, 'fetch', async (url) => url.endsWith('/config')
    ? { ok: true, json: async () => ({ configured: true }) }
    : { ok: false, json: async () => ({ detail: 'Claude API 키를 확인해 주세요.' }) })
  const top = recommendTop3(options).candidates
  const seats = top.map((candidate) => candidate.seats.join())
  const result = await fetchReasons({ layout, top, requests: options.requests, enabled: true, onStatus: (message) => messages.push(message) })
  assert.deepEqual(result, [])
  assert.match(messages[0], /키.*좌석 자료/)
  assert.deepEqual(top.map((candidate) => candidate.seats.join()), seats)
})

test('four split passengers can use rear-only alternatives despite the overall search limit', () => {
  const rows = Array.from({ length: 60 }, (_, i) => [i + 1, 'Y', ['A', 'F'], 1])
  const seats = Object.fromEntries(rows.flatMap(([row]) => ['A', 'F'].map((letter) =>
    [row + letter, [row <= 20 ? 0 : row <= 40 ? 1 : 2, 1, 0, 50, 50, 4, 4, row <= 20 ? 100 : 50, 0]])))
  const synthetic = { seats, rows, facilities: [] }
  const result = recommendTop3({ layout: synthetic, cabin: 'Y', pattern: [1, 1, 1, 1],
    requests: [[], [], [], []], location: { sameDeck: true } })
  const rear = result.candidates.find((candidate) => candidate.seats.every((id) => seats[id][0] === 2))
  assert.ok(rear, 'rear-only combinations must survive the front branch search budget')
  assert.equal(rear.split, 0)
  assert.ok(rear.score >= 102)
  for (const candidate of result.candidates) assert.equal(new Set(candidate.seats).size, 4)
})

test('regional exploration never relaxes passenger requirements or permits another deck', () => {
  const result = recommendTop3({ layout, cabin: 'Y', pattern: [1, 1, 1, 1],
    requests: [['window'], ['aisle'], ['window'], ['aisle']], location: { sameDeck: true, sameRow: true } })
  assert.ok(result.candidates.length)
  for (const candidate of result.candidates) {
    assert.equal(new Set(candidate.example.map((block) => block.row.joinKey)).size, 1)
    for (let i = 0; i < 4; i++) assert.ok(partySeatMatches(layout.seats[candidate.seats[i]], i % 2 ? 'aisle' : 'window'))
  }
})
