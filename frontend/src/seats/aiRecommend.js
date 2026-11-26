// 실험: 좌석 추천 계산을 Gemini 에 맡긴다 (담당: 이윤성). 조건은 사람이 화면에서 고르고, AI 는 자리만 고른다.
// AI 답은 여기서 좌석표와 대조해 다시 검사하고, 틀리거나 AI 를 못 쓰면 기존 계산(recommendParty)으로 추천한다.
// 끄려면 USE_GEMINI 를 false 로 바꾸면 된다. 서버 쪽은 backend/app/ai_seats.py.
import { partyRowKey, partySeatMatches } from '../../../viewer/party.js'
import { hasSeatRestriction, hasSeatTrait } from '../../../viewer/seatTraits.js'

export const USE_GEMINI = true

const TAGS = [
  ['W', (s) => hasSeatTrait(s, 'window')], ['A', (s) => hasSeatTrait(s, 'aisle')], ['M', (s) => hasSeatTrait(s, 'middle')],
  ['L', (s) => hasSeatTrait(s, 'extra_legroom')], ['F', (s) => hasSeatTrait(s, 'front_preferred')],
  ['K', (s) => hasSeatTrait(s, 'bulkhead')], ['B', (s) => hasSeatTrait(s, 'bassinet')], ['E', (s) => hasSeatTrait(s, 'exit_row')],
  ['P', (s) => hasSeatRestriction(s, 'pet_designated')], ['H', (s) => hasSeatRestriction(s, 'disabled_designated')],
]

// 좌석표를 AI 가 읽을 글자로: "28: A(W lav80 door60 quiet74)B(M) | ..." (2층 기종만 "2층 28: ...")
// 이 일행 누구도 앉을 수 없는 자리(제한 좌석, 아무도 요청하지 않은 지정석)는 "." 으로 빼서 AI 가 고르지 못하게 한다.
export function seatMapText(layout, cabin, requests) {
  const rows = layout.rows.filter((row) => row[1] === cabin)
  const twoDecks = rows.some((row) => (row[3] ?? 1) !== 1)
  const allowed = requests.reduce((bits, keys) => bits | allowedBits(keys), 0)
  return rows.map(([number, , groups, deck = 1]) => {
    const cells = groups.map((letters) => [...letters].map((letter) => {
      const seat = layout.seats[number + letter]
      if (letter === '.' || !seat || seat[2] == null || (seat[2] & ~allowed)) return '.'
      const tags = TAGS.filter(([, test]) => test(seat)).map(([tag]) => tag)
      if (seat[3] != null) tags.push('lav' + seat[3])
      if (seat[4] != null) tags.push('door' + seat[4])
      if (seat[7] != null) tags.push('quiet' + seat[7])
      return letter + '(' + tags.join(' ') + ')'
    }).join(''))
    return `${twoDecks ? deck + '층 ' : ''}${number}: ${cells.join(' | ')}`
  }).join('\n')
}

// 지정석(반려동물 1·장애인 2·비상구 조건 8)은 그 조건을 고른 승객만, 제한 좌석(4)은 아무도 안 된다 — party.js 와 같은 규칙
function allowedBits(keys) {
  return (keys.includes('pet') ? 1 : 0) | (keys.includes('accessible') ? 2 : 0) | (keys.includes('exitRow') ? 8 : 0)
}

// AI 가 고른 좌석이 조건을 다 지키는지 검사하고, 맞으면 기존 결과 화면이 쓰는 example 블록으로 바꾼다.
export function checkAiSeats(layout, cabin, seatIds, pattern, requests, location) {
  if (seatIds.length !== requests.length || seatIds.some((id) => !id)) return { error: '모든 승객의 자리를 고르지 못했어요.' }
  if (new Set(seatIds).size !== seatIds.length) return { error: '같은 자리를 두 번 골랐어요.' }
  const where = new Map()
  for (const row of layout.rows) {
    if (row[1] !== cabin) continue
    row[2].forEach((letters, group) => [...letters].forEach((letter, index) => {
      if (letter !== '.') where.set(row[0] + letter, { row: { joinKey: partyRowKey(row), deck: row[3] ?? 1 }, group, index })
    }))
  }
  for (const [person, id] of seatIds.entries()) {
    const seat = layout.seats[id]
    if (!where.has(id) || !seat || seat[2] == null) return { error: `${id}는 이 등급 좌석표에 없어요.` }
    if (seat[2] & ~allowedBits(requests[person])) return { error: `${id}는 승객 ${person + 1}이 앉을 수 없는 지정·제한 좌석이에요.` }
    const missing = requests[person].find((key) => !partySeatMatches(seat, key))
    if (missing) return { error: `${id}는 승객 ${person + 1}의 조건(${missing})에 맞지 않아요.` }
  }
  const spots = seatIds.map((id, person) => ({ id, person, ...where.get(id) }))
  if (location.sameRow && new Set(spots.map((s) => s.row.joinKey)).size > 1) return { error: '모두 같은 열이 아니에요.' }
  if (location.sameDeck && new Set(spots.map((s) => s.row.deck)).size > 1) return { error: '모두 같은 층이 아니에요.' }
  // 같은 열·같은 묶음에서 바로 이웃한 자리끼리 한 덩어리 → 덩어리 크기가 고른 배치와 같아야 한다
  spots.sort((a, b) => a.row.joinKey.localeCompare(b.row.joinKey) || a.group - b.group || a.index - b.index)
  const example = []
  for (const spot of spots) {
    const last = example.at(-1)
    if (last && last.row.joinKey === spot.row.joinKey && last.group === spot.group && last.end + 1 === spot.index) {
      last.ids.push(spot.id)
      last.people.push(spot.person)
      last.end = spot.index
    } else {
      example.push({ row: spot.row, group: spot.group, start: spot.index, end: spot.index, ids: [spot.id], people: [spot.person] })
    }
  }
  const sizes = (list) => [...list].sort((a, b) => b - a).join(',')
  if (sizes(example.map((block) => block.ids.length)) !== sizes(pattern)) return { error: '고른 일행 배치와 붙어 앉는 모양이 달라요.' }
  return { example, eligible: new Set(seatIds) }
}

export async function recommendWithGemini({ layout, cabin, pattern, requests, priorities, location }) {
  let response
  try {
    response = await fetch('/api/seat-recommendations/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pattern, same_row: location.sameRow, same_deck: location.sameDeck,
        passengers: requests, priorities, seats: seatMapText(layout, cabin, requests),
      }),
    })
  } catch {
    return { error: 'AI 서버에 연결하지 못했어요.' }
  }
  const data = await response.json().catch(() => null)
  if (!response.ok) return { error: typeof data?.detail === 'string' ? data.detail : 'AI 추천을 받지 못했어요.' }
  if (!data.seats.some(Boolean)) return { error: data.reason || 'AI가 조건에 맞는 조합을 찾지 못했어요.' }
  const checked = checkAiSeats(layout, cabin, data.seats, pattern, requests, location)
  return checked.error ? { error: 'AI 답이 조건에 맞지 않아요: ' + checked.error } : { ...checked, reason: data.reason }
}
