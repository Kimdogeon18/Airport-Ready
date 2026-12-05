import assert from 'node:assert/strict'
import { recommendTop3 } from '../src/seats/aiRecommend.js'
import { rankCandidates, scoreWeights, seatScore, selectRecommendations } from '../src/seats/seatScoring.js'

const layout = {
  rows: [[1, 'Y', ['ABC'], 1], [2, 'Y', ['ABC'], 1]],
  seats: {
    '1A': [0, 1, 0, 90, 80, 1, 1, 60],
    '1B': [0, 4, 0, 80, 70, 1, 1, 70],
    '1C': [0, 2, 0, 70, 60, 1, 1, 80],
    '2A': [1, 1, 0, 60, 50, 1, 1, 90],
    '2B': [1, 4, 0, 50, 40, 1, 1, 95],
    '2C': [1, 2, 0, 40, 30, 1, 1, 100],
  },
}
const input = {
  layout, cabin: 'Y', pattern: [1], requests: [[]],
  location: { sameRow: false, sameDeck: true }, scoreOrder: ['lav'],
}
const originalFetch = globalThis.fetch
try {
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    return { ok: true, json: async () => ({ configured: false }) }
  }
  const withoutKey = await recommendTop3(input)
  assert.equal(calls, 1)
  assert.equal(withoutKey.candidates[0].seats[0], '1A')
  assert.ok(withoutKey.candidates.some((candidate) => candidate.zone === 'middle'))
  assert.match(withoutKey.note, /Claude 키/)

  globalThis.fetch = async () => ({ ok: false, status: 404 })
  const outdated = await recommendTop3(input)
  assert.match(outdated.note, /업데이트/)
  assert.doesNotMatch(outdated.note, /키를 설정/)

  globalThis.fetch = async () => ({ ok: false, status: 503 })
  assert.match((await recommendTop3(input)).note, /설정 상태를 확인하지 못해/)

  globalThis.fetch = async () => ({ ok: true, json: async () => ({}) })
  assert.match((await recommendTop3(input)).note, /설정 응답/)

  globalThis.fetch = async (url) => ({
    ok: true,
    json: async () => url.endsWith('/config')
      ? { configured: true }
      : { picks: [{ index: -1 }, { index: 1.2 }, { index: 500 },
        { index: 1, reason: '검토 결과' }, { index: 1 }] },
  })
  const reviewed = await recommendTop3(input)
  assert.equal(reviewed.candidates[0].reason, '검토 결과')
  assert.equal(new Set(reviewed.candidates.map((item) => item.seats.join())).size, 3)

  globalThis.fetch = async () => { throw new Error('network failure') }
  const offline = await recommendTop3(input)
  assert.deepEqual(offline.candidates.map((item) => item.seats), withoutKey.candidates.map((item) => item.seats))

  const capped = rankCandidates(layout, 'Y', [1], [[]], input.location, scoreWeights(['lav']), 12, 0)
  assert.equal(capped.complete, false)
  assert.ok(capped.candidates.length)
  assert.equal(seatScore([0, 0, 0, null], { lav: 1 }), null)
  assert.equal(seatScore([0, 0, 0, 81, null, 0, 0, null], { lav: 0.5, quiet: 0.5 }), 81)

  const large = { rows: [], seats: {} }
  for (let row = 1; row <= 100; row++) {
    large.rows.push([row, 'Y', ['AB'], 1])
    const zone = row <= 80 ? 0 : row <= 90 ? 1 : 2
    for (const letter of 'AB') large.seats[row + letter] = [zone, 2 | (zone === 0 ? 16 : 0), 0, 101 - row, 101 - row, 1, 1, 101 - row]
  }
  const ranked = rankCandidates(large, 'Y', [1], [['aisle']], input.location, scoreWeights(['door']))
  const balanced = selectRecommendations(ranked.candidates)
  assert.equal(balanced[0].seats[0], ranked.candidates[0].seats[0])
  assert.deepEqual(new Set(balanced.map((candidate) => candidate.zone)), new Set(['front', 'middle', 'back']))
  const frontOnly = rankCandidates(large, 'Y', [1], [['aisle', 'front']], input.location, scoreWeights(['door']))
  assert.ok(frontOnly.candidates.length)
  assert.ok(selectRecommendations(frontOnly.candidates).every((candidate) => candidate.zone === 'front'))
  console.log('AI key absence, invalid indices, duplicate picks, offline fallback, bounded search and missing scores passed')
} finally {
  globalThis.fetch = originalFetch
}
