// 좌석 조합 후보 찾기와 순위 (담당: 이윤성).
// 1) 좌석마다 특징을 뽑는다: 위치, 화장실·갤리 바로 옆, 등받이 제한, 아기 요람 근처, 엔진 소음, 레그룸
// 2) 사람이 고른 조건(화장실 가까이 포함)을 지키고 "피하고 싶은 자리"는 빼서 조합을 찾는다
// 3) 좌석 점수 = 100 − 비선호 감점 + 레그룸 가점 (+ 동점이면 조용한 자리 조금 우선), 조합 = 평균 − 일행 거리 감점
// 화면에는 점수를 보이지 않고 순위만 보여 준다.
import { partyBlocks, partySeatMatches } from '../../../viewer/party.js'
import { hasSeatTrait } from '../../../viewer/seatTraits.js'

// 비선호 요소: 항상 감점하고, "피하고 싶은 자리"로 고르면 아예 뺀다.
// 감점 크기는 100점 만점 기준. 화장실 가까이를 골라도 "바로 옆"은 줄·냄새·문 소리 때문에 감점한다.
export const DISLIKES = {
  middle: { label: '가운데 자리', penalty: 12 },
  lavatory: { label: '화장실 바로 옆', penalty: 15 },
  galley: { label: '갤리(주방) 바로 옆', penalty: 10 },
  recline: { label: '등받이 제한 (뒤가 벽)', penalty: 12 },
  baby: { label: '아기 요람 근처', penalty: 6 },
  loud: { label: '엔진 소음이 큰 자리', penalty: 10 },  // 엔진 소음 점수 40점 미만
}
const LEGROOM_BONUS = 6
const LOUD_BELOW = 40
const QUIET_TIEBREAK = 0.05  // 감점이 같으면 엔진 소음 점수(0~100)가 높은 자리를 조금 앞에 (최대 +5)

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

// 한 자리의 점수와 내역. ignore: 감점하지 않을 비선호 (예: 요람을 원하는 일행이면 아기 근처 감점 안 함)
export function seatDetail(layout, id, ignore = new Set()) {
  const seat = layout.seats[id]
  const feature = seatFeatures(layout).get(id) ?? {}
  const minus = Object.entries(DISLIKES).filter(([key]) => feature[key] && !ignore.has(key))
  const plus = feature.legroom ? LEGROOM_BONUS : 0
  const score = 100 - minus.reduce((sum, [, d]) => sum + d.penalty, 0) + plus + QUIET_TIEBREAK * (seat[7] ?? 50)
  return {
    seat: id, position: feature.position ?? '', score: Math.round(score * 10) / 10,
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
const BLOCKS_PER_ZONE = 15
const MAX_COMBOS = 4000
const MAX_SEARCH_STEPS = 10000

// 조건을 지키는 조합 후보를 점수 순으로.
// 각 후보: { seats: [승객별 좌석], example: [블록], score, details: [좌석별 내역], split }
export function findCandidates(layout, cabin, pattern, requests, location, avoid = new Set(), limit = 12) {
  const size = requests.length
  const ignore = new Set(requests.some((keys) => keys.includes('bassinet')) ? ['baby'] : [])
  const detail = new Map()
  const detailOf = (id) => {
    if (!detail.has(id)) detail.set(id, seatDetail(layout, id, ignore))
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
    // 구역(앞·중간·뒤)마다 상위 블록도 넣어서, 점수가 비슷하면 뒤쪽 자리도 후보가 되게 한다
    const byZone = [0, 1, 2].flatMap((zone) => ranked.filter((block) => layout.seats[block.ids[0]]?.[0] === zone).slice(0, BLOCKS_PER_ZONE))
    pools.set(piece, [...new Set([...ranked.slice(0, BLOCKS_PER_SIZE), ...special.slice(0, BLOCKS_PER_SIZE), ...byZone])])
  }
  const pieces = [...pattern].sort((a, b) => b - a)
  const results = []
  const seen = new Set()
  const sameGroupKey = (block) => location.sameRow ? block.row.joinKey : location.sameDeck ? block.row.deck : 0
  function collect(scope) {
    if (pieces.some((piece) => !scope.get(piece).length)) return
    let tried = 0
    let steps = 0
    function search(index, chosen) {
      if (tried >= MAX_COMBOS || steps >= MAX_SEARCH_STEPS) return
      steps++
      if (index === pieces.length) {
        tried++
        const ids = chosen.flatMap((block) => block.ids)
        const people = seatPeople(layout, ids, requests, avoid)
        if (!people) return
        const seats = []
        ids.forEach((id, i) => { seats[people[i]] = id })
        const key = seats.join(',')
        if (seen.has(key)) return
        seen.add(key)
        let at = 0
        const example = chosen.map((block) => ({ ...block, people: block.ids.map(() => people[at++]) }))
        const details = seats.map(detailOf)
        const split = splitPenalty(chosen)
        const score = Math.round((details.reduce((sum, d) => sum + d.score, 0) / details.length - split) * 10) / 10
        const zones = [...new Set(seats.map((id) => layout.seats[id][0]))].sort()
        const area = zones.map((zone) => ['앞쪽', '중간', '뒤쪽'][zone]).filter(Boolean).join(' · ')
        results.push({ seats, example, score, split, details, area })
        return
      }
      const pool = scope.get(pieces[index])
      for (let blockIndex = 0; blockIndex < pool.length; blockIndex++) {
        if (tried >= MAX_COMBOS || steps >= MAX_SEARCH_STEPS) break
        const block = pool[blockIndex]
        if (chosen.length && sameGroupKey(block) !== sameGroupKey(chosen[0])) continue
        if (!chosen.every((other) => compatible(block, other))) continue
        // 같은 크기 블록이 여럿이면 순서만 다른 같은 조합을 한 번만 본다
        if (index > 0 && pieces[index] === pieces[index - 1] && blockIndex <= pool.indexOf(chosen.at(-1))) continue
        search(index + 1, [...chosen, block])
      }
    }
    search(0, [])
  }
  // 전체 탐색의 앞쪽 가지가 한도를 소모해도 중간·뒤쪽 조합은 별도로 비교한다.
  // 승객 조건은 각 탐색에 동일하게 적용하므로 앞쪽 지정석 등을 임의로 뒤로 보내지 않는다.
  for (const zone of [0, 1, 2]) {
    const scope = new Map([...pools].map(([piece, pool]) => [piece,
      pool.filter((block) => block.ids.every((id) => layout.seats[id][0] === zone)),
    ]))
    collect(scope)
  }
  // 서로 다른 구역에만 조건 좌석이 있는 일행을 위해 전체 조합 탐색도 유지한다.
  collect(pools)
  results.sort((a, b) => b.score - a.score)
  // 비슷한 후보만 나오지 않게 고른다. 1위는 점수가 가장 높은 조합.
  // 그다음은 다른 구역의 점수 높은 조합을 먼저 비교한다.
  // 좌석 글자만 다르게 만들려고 더 멀리 흩어 앉는 조합을 앞세우지 않는다.
  const zonesOf = (candidate) => [...new Set(candidate.seats.map((id) => layout.seats[id]?.[0]))].sort().join()
  const lettersOf = (candidate) => [...new Set(candidate.seats.map((id) => id.replace(/^\d+/, '')))].sort().join()
  const rowsOf = (candidate) => [...new Set(candidate.example.map((block) => block.row.joinKey))].sort().join()
  const overlaps = (candidate, list) => list.some((other) => candidate.seats.filter((id) => other.seats.includes(id)).length * 2 > size)
  const differs = (key) => (candidate, list) => list.every((other) => key(other) !== key(candidate))
  const passes = [
    differs(zonesOf),
    differs(rowsOf),
    differs(lettersOf),
    () => true,
  ]
  const picked = []
  for (const pass of passes) {
    for (const candidate of results) {
      if (picked.length >= limit) break
      if (!picked.includes(candidate) && !overlaps(candidate, picked) && pass(candidate, picked)) picked.push(candidate)
    }
  }
  return picked  // 다시 점수순으로 섞지 않는다: 같은 열 후보는 뒤에 남겨 둔다
}
