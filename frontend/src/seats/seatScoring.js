import { passengerBlocks, partyBlocks, partyMatch } from '../../../viewer/party.js'

export const SCORE_PREFERENCES = {
  lav: ['화장실 가까이', (seat) => seat[3]],
  quiet: ['엔진 소음 적게', (seat) => seat[7]],
  door: ['빨리 내리기 (출입문 가까이)', (seat) => seat[4]],
}

export const ZONE_LABELS = { front: '앞쪽', middle: '중간', back: '뒤쪽', mixed: '여러 구역' }

// Keep the first ranked result, then offer the best available alternatives in other zones.
export function selectRecommendations(candidates, count = 3) {
  const selected = candidates.slice(0, 1)
  const zones = new Set(selected.map((candidate) => candidate.zone))
  for (const candidate of candidates) {
    if (selected.length >= count) break
    if (candidate.zone && !zones.has(candidate.zone)) {
      selected.push(candidate)
      zones.add(candidate.zone)
    }
  }
  for (const candidate of candidates) {
    if (selected.length >= count) break
    if (!selected.includes(candidate)) selected.push(candidate)
  }
  return selected
}

export function scoreWeights(order) {
  const selected = [...new Set(order)].filter((key) => Object.hasOwn(SCORE_PREFERENCES, key))
  const keys = selected.length ? selected : Object.keys(SCORE_PREFERENCES)
  const total = selected.length ? keys.length * (keys.length + 1) / 2 : keys.length
  return Object.fromEntries(keys.map((key, index) => [key, (selected.length ? keys.length - index : 1) / total]))
}

// Missing values stay unknown. Normalize weights over observed values only.
export function seatScore(seat, weights) {
  let root = 0
  let knownWeight = 0
  for (const [key, weight] of Object.entries(weights)) {
    const value = SCORE_PREFERENCES[key][1](seat)
    if (!Number.isFinite(value)) continue
    root += weight * Math.sqrt(Math.max(0, Math.min(100, value)))
    knownWeight += weight
  }
  return knownWeight ? (root / knownWeight) ** 2 : null
}

function compatible(a, b) {
  return a.row.joinKey !== b.row.joinKey || a.group !== b.group
    || a.end + 1 < b.start || b.end + 1 < a.start
}

function compareCandidates(a, b) {
  return (b.score ?? -1) - (a.score ?? -1) || b.coverage - a.coverage
    || a.seats.join(',').localeCompare(b.seats.join(','))
}

function makeCandidate(layout, example, weights, size) {
  const seats = Array(size)
  for (const block of example) block.ids.forEach((id, i) => { seats[block.people[i]] = id })
  const values = seats.map((id) => seatScore(layout.seats[id], weights)).filter(Number.isFinite)
  const score = values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length * 10) / 10 : null
  const parts = Object.fromEntries(Object.entries(SCORE_PREFERENCES).map(([key, [, read]]) => {
    const observations = seats.map((id) => read(layout.seats[id]))
    return [key, observations.every(Number.isFinite)
      ? Math.round(observations.reduce((sum, value) => sum + value, 0) / size) : null]
  }))
  const coverage = Math.round(seats.reduce((sum, id) => sum + Object.entries(weights).reduce(
    (weight, [key, value]) => weight + (Number.isFinite(SCORE_PREFERENCES[key][1](layout.seats[id])) ? value : 0), 0), 0) / size * 100)
  const zones = new Set(seats.map((id) => layout.seats[id][0]))
  const zone = zones.size === 1 ? ['front', 'middle', 'back'][[...zones][0]] : 'mixed'
  return { seats, example, score, parts, coverage, zone }
}

// Keep a feasible solution from the original solver before the bounded ranking search.
// No blocks are removed. The visit budget affects optimality, never existence.
export function rankCandidates(layout, cabin, pattern, requests, location, weights, limit = 12, maxVisits = 30000) {
  const size = requests.length
  const all = partyBlocks(layout, cabin, size, true)
  const pools = passengerBlocks(layout, all, pattern, requests)
  const seed = pools && partyMatch(pools, pattern, { ...location, exampleOnly: true })
  if (!seed) return { candidates: [], complete: true }
  const ranked = pools.map((pool) => pool.map((block) => ({
    ...block, estimate: block.ids.reduce((sum, id) => sum + (seatScore(layout.seats[id], weights) ?? 0), 0),
  })).sort((a, b) => b.estimate - a.estimate))
  const pieces = [...pattern].sort((a, b) => b - a)
  const capacity = limit * 5
  const scoredSeats = Object.values(layout.seats).every((seat) => seatScore(seat, weights) !== null)
  const candidates = [makeCandidate(layout, seed.example, weights, size)]
  const byZone = new Map()
  // Reserve valid alternatives before the global score search can prune lower-scoring zones.
  for (const [number, zone] of ['front', 'middle', 'back'].entries()) {
    const zonePools = ranked.map((pool) => pool.filter((block) => block.ids.every((id) => layout.seats[id][0] === number)))
    const match = partyMatch(zonePools, pattern, { ...location, exampleOnly: true })
    if (match) byZone.set(zone, makeCandidate(layout, match.example, weights, size))
  }
  let visits = 0
  let complete = true
  const seen = new Set([candidates[0].seats.join(',')])
  function search(index, chosen, used, previousIndex) {
    if (++visits > maxVisits) { complete = false; return }
    if (scoredSeats && candidates.length === capacity) {
      const upper = (chosen.reduce((sum, block) => sum + block.estimate, 0)
        + pieces.slice(index).reduce((sum, piece) => sum + (ranked[piece][0]?.estimate ?? 0), 0)) / size
      if (upper < candidates.at(-1).score - 0.05) return
    }
    if (index === pieces.length) {
      const candidate = makeCandidate(layout, chosen, weights, size)
      if (candidate.zone && (!byZone.has(candidate.zone)
        || compareCandidates(candidate, byZone.get(candidate.zone)) < 0)) byZone.set(candidate.zone, candidate)
      const key = candidate.seats.join(',')
      if (!seen.has(key)) {
        seen.add(key)
        candidates.push(candidate)
        candidates.sort(compareCandidates)
        if (candidates.length > capacity) candidates.pop()
      }
      return
    }
    const pool = ranked[pieces[index]]
    const start = index && pieces[index] === pieces[index - 1] ? previousIndex + 1 : 0
    for (let i = start; i < pool.length; i++) {
      if (!complete) break
      const block = pool[i]
      if (block.mask & used) continue
      if (chosen.length && (location.sameRow ? block.row.joinKey !== chosen[0].row.joinKey
        : location.sameDeck && block.row.deck !== chosen[0].row.deck)) continue
      if (!chosen.every((other) => compatible(block, other))) continue
      search(index + 1, [...chosen, block], used | block.mask, i)
    }
  }
  search(0, [], 0, -1)
  candidates.sort(compareCandidates)
  const diverse = []
  for (const candidate of candidates) {
    if (!diverse.some((other) => candidate.seats.filter((id) => other.seats.includes(id)).length * 2 > size)) diverse.push(candidate)
    if (diverse.length === limit) break
  }
  // Designated-seat requirements may legitimately make every alternative overlap.
  for (const candidate of candidates) {
    if (diverse.length === limit) break
    if (!diverse.includes(candidate)) diverse.push(candidate)
  }
  for (const candidate of byZone.values()) {
    if (diverse.some((item) => item.seats.join(',') === candidate.seats.join(','))) continue
    if (diverse.length === limit) {
      const replace = diverse.findLastIndex((item, index) => index > 0
        && diverse.filter((other) => other.zone === item.zone).length > 1)
      if (replace < 0) continue
      diverse.splice(replace, 1)
    }
    diverse.push(candidate)
  }
  return { candidates: diverse.sort(compareCandidates), complete }
}

export function findCandidates(...args) {
  return rankCandidates(...args).candidates
}
