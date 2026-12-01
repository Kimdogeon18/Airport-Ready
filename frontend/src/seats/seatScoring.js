// 좌석 조합 후보 찾기와 점수 (담당: 이윤성).
// 1) 좌석마다 특징을 뽑는다: 위치(창가·통로·가운데), 화장실·갤리 바로 옆, 등받이 제한, 아기 요람 근처, 레그룸
// 2) 사람이 고른 조건을 지키고 "피하고 싶은 자리"는 빼서 조합을 찾는다
// 3) 좌석 점수 = 선호 점수(화장실·엔진 소음·출입문, 고른 순서가 중요도) − 비선호 감점 + 가점, 조합 점수 = 평균 − 일행 거리 감점
// AI(Claude)는 상위 후보 중 3개를 고르고 좌석별 내역을 근거로 이유를 쓴다 (aiRecommend.js). AI 를 못 쓰면 점수 순 3개.
import { partyBlocks, partySeatMatches } from '../../../viewer/party.js'
import { hasSeatTrait } from '../../../viewer/seatTraits.js'

// 선호 점수: 좌석 데이터의 0~100 점수 (클수록 좋음). crawler/build_seats.py 가 만든다.
export const SCORE_PREFERENCES = {
  lav: ['화장실 가까이', (seat) => seat[3]],
  quiet: ['엔진 소음 적게', (seat) => seat[7]],
  door: ['빨리 내리기 (출입문 가까이)', (seat) => seat[4]],
}

// 비선호 요소: 항상 감점하고, "피하고 싶은 자리"로 고르면 아예 뺀다.
// 감점 크기는 100점 만점 기준. 화장실을 원해도 "바로 옆"은 줄·냄새·문 소리 때문에 감점한다 (2~4열 거리가 가장 좋다).
export const DISLIKES = {
  middle: { label: '가운데 자리', penalty: 12 },
  lavatory: { label: '화장실 바로 옆', penalty: 15 },
  galley: { label: '갤리(주방) 바로 옆', penalty: 10 },
  recline: { label: '등받이 제한 (뒤가 벽)', penalty: 12 },
  baby: { label: '아기 요람 근처', penalty: 6 },
  loud: { label: '엔진 소음이 큰 자리', penalty: 0 },  // 소음은 선호 점수에 이미 있다. 피하기로 고르면 소음 40점 미만을 뺀다
}
const LEGROOM_BONUS = 6
const LOUD_BELOW = 40

// 순위별 가중치: 1순위 3, 2순위 2, 3순위 1 → 합이 1 이 되게. 아무것도 안 고르면 셋을 같은 비중으로.
export function scoreWeights(order) {
  const keys = order.length ? order : Object.keys(SCORE_PREFERENCES)
  const raw = keys.map((key, index) => [key, order.length ? 3 - index : 1])
  const total = raw.reduce((sum, [, w]) => sum + w, 0)
  return Object.fromEntries(raw.map(([key, w]) => [key, w / total]))
}

// 선호 점수 = 가중 제곱근 평균 (power mean p=0.5).
// 그냥 평균이면 "화장실 100·소음 20" 과 "60·60" 이 같은 60점이지만, 이 식은 52점 대 60점으로
// 한쪽만 극단적인 자리보다 양쪽 다 괜찮은 중간 자리를 더 높게 친다. 점수가 없는 항목은 50점(보통)으로 본다.
export function preferenceScore(seat, weights) {
  let root = 0
  for (const [key, w] of Object.entries(weights)) {
    const value = SCORE_PREFERENCES[key][1](seat)
    root += w * Math.sqrt(Math.max(0, value ?? 50))
  }
  return root * root
}

// 좌석 특징 (배치마다 한 번 계산). 시설은 [종류, 앞 열, 뒤 열, 쪽(L·C·R), 층] = "앞 열과 뒤 열 사이"에 있다.
const featureCache = new WeakMap()
export function seatFeatures(layout) {
  if (featureCache.has(layout)) return featureCache.get(layout)
  const features = new Map()
  const rowsOnDeck = new Map()
  for (const [number, cabin, groups, deck = 1] of layout.rows) {
    if (!rowsOnDeck.has(deck)) rowsOnDeck.set(deck, [])
    rowsOnDeck.get(deck).push({ number, cabin, groups })
  }
  const facilities = (layout.facilities ?? []).map(([type, after, before, side, deck = 1]) => ({ type, after, before, side, deck }))
  const isWall = (f) => f.type === 'lavatory' || f.type === 'lavatory_accessible' || f.type === 'galley'
  for (const [deck, rows] of rowsOnDeck) {
    rows.sort((a, b) => a.number - b.number)
    const babyRows = rows.filter((r) => [...r.groups.join('')].some((l) => hasSeatTrait(layout.seats[r.number + l], 'bassinet')))
      .map((r) => r.number)
    rows.forEach((row, index) => {
      const next = rows[index + 1]
      const here = facilities.filter((f) => f.deck === deck && (f.after === row.number || f.before === row.number))
      const wallBehind = here.some((f) => isWall(f) && f.after === row.number)
        || !next || next.cabin !== row.cabin  // 객실 맨 뒷줄
        || [...next.groups.join('')].some((l) => hasSeatTrait(layout.seats[next.number + l], 'exit_row'))  // 비상구열 바로 앞
      const sides = row.groups.length === 1 ? ['C'] : row.groups.length === 2 ? ['L', 'R'] : ['L', 'C', 'R']
      row.groups.forEach((letters, group) => {
        const side = sides[Math.min(group, sides.length - 1)]
        for (const letter of letters) {
          const id = row.number + letter
          const seat = layout.seats[id]
          if (letter === '.' || !seat) continue
          // 화장실은 같은 쪽(통로) 줄만, 가운데(C) 화장실은 좁은 기체(2묶음)면 양쪽 다 영향
          const lavatory = here.some((f) => f.type.startsWith('lavatory')
            && (f.side === side || (f.side === 'C' && (side === 'C' || sides.length === 2))))
          features.set(id, {
            position: hasSeatTrait(seat, 'window') ? '창가' : hasSeatTrait(seat, 'aisle') ? '통로' : '가운데',
            middle: hasSeatTrait(seat, 'middle'),
            lavatory,
            galley: here.some((f) => f.type === 'galley'),
            recline: wallBehind,
            baby: !hasSeatTrait(seat, 'bassinet') && babyRows.some((r) => Math.abs(r - row.number) <= 1),
            loud: seat[7] != null && seat[7] < LOUD_BELOW,
            legroom: hasSeatTrait(seat, 'extra_legroom'),
          })
        }
      })
    })
  }
  featureCache.set(layout, features)
  return features
}

// 한 자리의 점수와 내역. options.ignore: 감점하지 않을 비선호 (예: 요람을 원하는 일행이면 아기 근처 감점 안 함)
export function seatDetail(layout, id, weights, ignore = new Set()) {
  const seat = layout.seats[id]
  const feature = seatFeatures(layout).get(id) ?? {}
  const preference = preferenceScore(seat, weights)
  const minus = Object.entries(DISLIKES).filter(([key, { penalty }]) => penalty && feature[key] && !ignore.has(key))
  const plus = feature.legroom ? LEGROOM_BONUS : 0
  const score = Math.max(0, Math.min(100, preference - minus.reduce((sum, [, d]) => sum + d.penalty, 0) + plus))
  return {
    seat: id, position: feature.position ?? '', score: Math.round(score * 10) / 10,
    preference: Math.round(preference), lav: seat[3] ?? null, quiet: seat[7] ?? null, door: seat[4] ?? null,
    minus: minus.map(([, d]) => `${d.label} -${d.penalty}`), plus: plus ? [`레그룸 +${plus}`] : [],
  }
}

// 지정석(반려동물 1·장애인 2·비상구 조건 8)은 그 조건을 고른 승객만, 제한 좌석(4)은 아무도 안 된다 — party.js 와 같은 규칙
export function allowedBits(keys) {
  return (keys.includes('pet') ? 1 : 0) | (keys.includes('accessible') ? 2 : 0) | (keys.includes('exitRow') ? 8 : 0)
}

function fits(layout, id, keys, avoid) {
  const seat = layout.seats[id]
  if (!seat || seat[2] == null || (seat[2] & ~allowedBits(keys)) || !keys.every((key) => partySeatMatches(seat, key))) return false
  const feature = seatFeatures(layout).get(id) ?? {}
  // 요람을 원한 승객은 "아기 근처 피하기"와 상관없이 요람 자리에 앉을 수 있다
  return [...avoid].every((key) => !feature[key] || (key === 'baby' && keys.includes('bassinet')))
}

// 같은 열·같은 통로 묶음의 블록끼리는 사이에 빈자리가 있어야 "따로 앉는" 것이다 — party.js partyMatch 와 같은 규칙
function compatible(a, b) {
  return a.row.joinKey !== b.row.joinKey || a.group !== b.group || a.end + 1 < b.start || b.end + 1 < a.start
}

// 일행이 따로 앉으면 가장 먼 두 묶음 사이 열 수만큼 감점 (1열 차이는 괜찮고, 그 뒤로 1열마다 2점, 최대 10점)
function splitPenalty(blocks) {
  const rows = blocks.map((block) => Number(block.row.joinKey.split(':')[1]))
  return Math.min(10, Math.max(0, Math.max(...rows) - Math.min(...rows) - 1) * 2)
}

// 블록들에 승객을 앉히는 방법 하나 (조건을 다 지키게). 최대 4명이라 순열을 그대로 본다.
function seatPeople(layout, ids, requests, avoid) {
  const permute = (rest, chosen) => {
    if (!rest.length) return chosen
    for (const person of rest) {
      if (!fits(layout, ids[chosen.length], requests[person], avoid)) continue
      const found = permute(rest.filter((p) => p !== person), [...chosen, person])
      if (found) return found
    }
    return null
  }
  return permute(requests.map((_, i) => i), [])
}

const BLOCKS_PER_SIZE = 40   // 점수 상위 블록만 조합한다 (조건 좌석이 있는 블록은 따로 더한다)
const MAX_COMBOS = 4000

// 조건을 지키는 조합 후보를 점수 순으로.
// 각 후보: { seats: [승객별 좌석], example: [블록], score, parts: {lav, quiet, door}, details: [좌석별 내역], split }
export function findCandidates(layout, cabin, pattern, requests, location, weights, avoid = new Set(), limit = 12) {
  const size = requests.length
  const ignore = new Set(requests.some((keys) => keys.includes('bassinet')) ? ['baby'] : [])
  const detail = new Map()
  const detailOf = (id) => {
    if (!detail.has(id)) detail.set(id, seatDetail(layout, id, weights, ignore))
    return detail.get(id)
  }
  const all = partyBlocks(layout, cabin, size, true)
  const blockScore = (block) => block.ids.reduce((sum, id) => sum + detailOf(id).score, 0) / block.ids.length
  const wanted = requests.filter((keys) => keys.length)
  const pools = new Map()
  for (const piece of new Set(pattern)) {
    const usable = all[piece].filter((block) => block.ids.every((id) => requests.some((keys) => fits(layout, id, keys, avoid))))
    const ranked = [...usable].sort((a, b) => blockScore(b) - blockScore(a))
    const special = ranked.filter((block) => block.ids.some((id) => wanted.some((keys) => fits(layout, id, keys, avoid))))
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
      const people = seatPeople(layout, ids, requests, avoid)
      if (!people) return
      const seats = []
      ids.forEach((id, i) => { seats[people[i]] = id })
      let at = 0
      const example = chosen.map((block) => ({ ...block, people: block.ids.map(() => people[at++]) }))
      const details = seats.map(detailOf)
      const average = (pick) => Math.round(details.reduce((sum, d) => sum + (pick(d) ?? 50), 0) / details.length)
      const split = splitPenalty(chosen)
      const score = Math.round((details.reduce((sum, d) => sum + d.score, 0) / details.length - split) * 10) / 10
      results.push({ seats, example, score, split, details,
        parts: { lav: average((d) => d.lav), quiet: average((d) => d.quiet), door: average((d) => d.door) } })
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
