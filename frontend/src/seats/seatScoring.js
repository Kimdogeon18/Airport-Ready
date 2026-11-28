// 좌석 조합 후보 찾기와 점수 (담당: 이윤성).
// 조건(인원·일행 배치·승객별 조건·같은 열/층)을 지키는 조합을 찾고, 사람이 고른 점수 조건으로 순위를 매긴다.
// AI(Claude)는 여기서 나온 상위 후보 중에서 3개를 고르고 이유를 쓴다 (aiRecommend.js). AI 를 못 쓰면 점수 순 상위 3개.
import { partyBlocks, partySeatMatches } from '../../../viewer/party.js'

// 점수 조건: 좌석 데이터의 0~100 점수 (클수록 좋음). crawler/build_seats.py 가 만든다.
export const SCORE_PREFERENCES = {
  lav: ['화장실 가까이', (seat) => seat[3]],
  quiet: ['엔진 소음 적게', (seat) => seat[7]],
  door: ['빨리 내리기 (출입문 가까이)', (seat) => seat[4]],
}

// 순위별 가중치: 1순위 3, 2순위 2, 3순위 1 → 합이 1 이 되게. 아무것도 안 고르면 셋을 같은 비중으로.
export function scoreWeights(order) {
  const keys = order.length ? order : Object.keys(SCORE_PREFERENCES)
  const raw = keys.map((key, index) => [key, order.length ? 3 - index : 1])
  const total = raw.reduce((sum, [, w]) => sum + w, 0)
  return Object.fromEntries(raw.map(([key, w]) => [key, w / total]))
}

// 한 자리 점수 = 가중 제곱근 평균 (power mean p=0.5).
// 그냥 평균이면 "화장실 100·소음 20" 과 "60·60" 이 같은 60점이지만, 이 식은 52점 대 60점으로
// 한쪽만 극단적인 자리보다 양쪽 다 괜찮은 중간 자리를 더 높게 친다. 점수가 없는 항목은 50점(보통)으로 본다.
export function seatScore(seat, weights) {
  let root = 0
  for (const [key, w] of Object.entries(weights)) {
    const value = SCORE_PREFERENCES[key][1](seat)
    root += w * Math.sqrt(Math.max(0, value ?? 50))
  }
  return root * root
}

// 지정석(반려동물 1·장애인 2·비상구 조건 8)은 그 조건을 고른 승객만, 제한 좌석(4)은 아무도 안 된다 — party.js 와 같은 규칙
export function allowedBits(keys) {
  return (keys.includes('pet') ? 1 : 0) | (keys.includes('accessible') ? 2 : 0) | (keys.includes('exitRow') ? 8 : 0)
}

function fits(seat, keys) {
  return seat && seat[2] != null && !(seat[2] & ~allowedBits(keys)) && keys.every((key) => partySeatMatches(seat, key))
}

// 같은 열·같은 통로 묶음의 블록끼리는 사이에 빈자리가 있어야 "따로 앉는" 것이다 — party.js partyMatch 와 같은 규칙
function compatible(a, b) {
  return a.row.joinKey !== b.row.joinKey || a.group !== b.group || a.end + 1 < b.start || b.end + 1 < a.start
}

// 블록들에 승객을 앉히는 방법 하나 (조건을 다 지키게). 최대 4명이라 순열을 그대로 본다.
function seatPeople(layout, ids, requests) {
  const people = requests.map((_, i) => i)
  const permute = (rest, chosen) => {
    if (!rest.length) return chosen
    const index = chosen.length
    for (const person of rest) {
      if (!fits(layout.seats[ids[index]], requests[person])) continue
      const found = permute(rest.filter((p) => p !== person), [...chosen, person])
      if (found) return found
    }
    return null
  }
  return permute(people, [])
}

const BLOCKS_PER_SIZE = 40   // 점수 상위 블록만 조합한다 (조건 좌석이 있는 블록은 따로 더한다)
const MAX_COMBOS = 4000

// 조건을 지키는 조합 후보를 점수 순으로. 각 후보: { seats: [승객별 좌석], example: [블록], score, parts }
export function findCandidates(layout, cabin, pattern, requests, location, weights, limit = 12) {
  const size = requests.length
  const all = partyBlocks(layout, cabin, size, true)
  const blockScore = (block) => block.ids.reduce((sum, id) => sum + seatScore(layout.seats[id], weights), 0) / block.ids.length
  const wanted = requests.filter((keys) => keys.length)
  const pools = new Map()
  for (const piece of new Set(pattern)) {
    const usable = all[piece].filter((block) => block.ids.every((id) => requests.some((keys) => fits(layout.seats[id], keys))))
    const ranked = [...usable].sort((a, b) => blockScore(b) - blockScore(a))
    const special = ranked.filter((block) => block.ids.some((id) => wanted.some((keys) => fits(layout.seats[id], keys))))
    pools.set(piece, [...new Set([...ranked.slice(0, BLOCKS_PER_SIZE), ...special.slice(0, BLOCKS_PER_SIZE)])])
  }
  const pieces = [...pattern].sort((a, b) => b - a)
  const results = []
  let tried = 0
  const sameGroupKey = (block) => location.sameRow ? block.row.joinKey : location.sameDeck ? block.row.deck : 0
  function search(index, chosen) {
    if (tried > MAX_COMBOS) return
    if (index === pieces.length) {
      tried++
      const ids = chosen.flatMap((block) => block.ids)
      const people = seatPeople(layout, ids, requests)
      if (!people) return
      const seats = []
      ids.forEach((id, i) => { seats[people[i]] = id })
      let at = 0
      const example = chosen.map((block) => ({ ...block, people: block.ids.map(() => people[at++]) }))
      const parts = Object.fromEntries(Object.keys(SCORE_PREFERENCES).map((key) => [key,
        Math.round(ids.reduce((sum, id) => sum + (SCORE_PREFERENCES[key][1](layout.seats[id]) ?? 50), 0) / ids.length)]))
      const score = Math.round(ids.reduce((sum, id) => sum + seatScore(layout.seats[id], weights), 0) / ids.length * 10) / 10
      results.push({ seats, example, score, parts })
      return
    }
    for (const block of pools.get(pieces[index])) {
      if (chosen.length && sameGroupKey(block) !== sameGroupKey(chosen[0])) continue
      if (!chosen.every((other) => compatible(block, other))) continue
      // 같은 크기 블록이 여럿이면 순서만 다른 같은 조합을 한 번만 본다
      if (index > 0 && pieces[index] === pieces[index - 1] && pools.get(pieces[index]).indexOf(block) <= pools.get(pieces[index]).indexOf(chosen.at(-1))) continue
      search(index + 1, [...chosen, block])
    }
  }
  search(0, [])
  results.sort((a, b) => b.score - a.score)
  // 비슷한 후보만 나오지 않게: 좌석이 절반 넘게 겹치면 빼고, 같은 열(들)에 앉는 후보는 뒤로 미룬다 (예: 29A 와 29J)
  const rowsOf = (candidate) => [...new Set(candidate.example.map((block) => block.row.joinKey))].sort().join()
  const overlaps = (candidate, list) => list.some((other) => candidate.seats.filter((id) => other.seats.includes(id)).length * 2 > size)
  const picked = []
  for (const candidate of results) {
    if (picked.length >= limit) break
    if (!overlaps(candidate, picked) && !picked.some((other) => rowsOf(other) === rowsOf(candidate))) picked.push(candidate)
  }
  for (const candidate of results) {
    if (picked.length >= limit) break
    if (!picked.includes(candidate) && !overlaps(candidate, picked)) picked.push(candidate)
  }
  return picked.sort((a, b) => b.score - a.score)
}
