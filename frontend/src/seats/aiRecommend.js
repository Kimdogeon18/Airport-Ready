// 좌석 추천 1·2·3위 (담당: 이윤성).
// 순위: seatScoring.js 가 조건을 지키고 피하고 싶은 자리를 뺀 조합을 찾아 정한다 (코드).
// 이유: Claude API 가 순위마다 추천 이유 한 줄을 쓴다 (backend/app/ai_seats.py). 순위는 바꾸지 않는다.
// Claude 를 못 쓰면 이유 없이 순위만 보여 준다. 끄려면 USE_AI = false.
import { DISLIKES, findCandidates, seatFeatures } from './seatScoring.js'

// 순위는 코드로 먼저 표시하고, AI 이유를 받지 못하면 좌석 자료 설명을 유지한다.
export const USE_AI = true
const PICKS = 3
const AREAS = ['앞', '중간', '뒤']

export function recommendTop3({ layout, cabin, pattern, requests, location, avoid = [] }) {
  let candidates = findCandidates(layout, cabin, pattern, requests, location, new Set(avoid))
  let note
  if (!candidates.length && avoid.length) {
    // 피하고 싶은 자리를 다 빼면 조합이 없을 때: 빼지 않고 감점만 해서 다시 찾는다
    candidates = findCandidates(layout, cabin, pattern, requests, location)
    if (candidates.length) note = `피하고 싶은 자리(${avoid.map((key) => DISLIKES[key].label).join(', ')})를 모두 빼면 조합이 없어서, 되도록 피한 순서로 보여 드려요.`
  }
  return { candidates: candidates.slice(0, PICKS), note }
}

// Claude 에 넘길 좌석 사실 (점수 대신 사람이 읽을 수 있는 말)
function seatFacts(layout, id) {
  const seat = layout.seats[id]
  const feature = seatFeatures(layout).get(id) ?? {}
  const notes = []
  if (seat[5] != null) notes.push(`화장실까지 ${seat[5]}열`)
  if (seat[7] != null) notes.push(`엔진 조용함 ${seat[7]}점(100이 가장 조용)`)
  for (const [key, { label }] of Object.entries(DISLIKES)) if (feature[key]) notes.push(label)
  if (feature.legroom) notes.push('레그룸')
  return { seat: id, position: feature.position ?? '', notes }
}

// 순위마다 이유 한 줄. 실패하면 빈 배열 (화면은 순위만 보여 준다)
export async function fetchReasons({ layout, top, requests, avoid = [], signal, enabled = USE_AI, onStatus }) {
  if (!enabled || !top.length) return []
  try {
    const timeout = AbortSignal.timeout(45000)
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout
    const config = await fetch('/api/seat-recommendations/ai/config', { signal: requestSignal, cache: 'no-store' })
    if (!config.ok || (await config.json()).configured !== true) {
      onStatus?.('AI 추천 이유를 사용할 수 없어 좌석 자료 기준의 설명을 표시해요.')
      return []
    }
    const response = await fetch('/api/seat-recommendations/ai', {
      method: 'POST', signal: requestSignal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passengers: requests, avoid,
        candidates: top.map((candidate) => ({
          seats: candidate.seats,
          area: AREAS[layout.seats[candidate.seats[0]]?.[0]] ?? '',
          details: candidate.seats.map((id) => seatFacts(layout, id)),
        })),
      }),
    })
    const data = await response.json().catch(() => null)
    if (!response.ok || !Array.isArray(data?.picks)) {
      const detail = typeof data?.detail === 'string' ? data.detail : 'AI 추천 이유를 가져오지 못했어요.'
      onStatus?.(detail + ' 좌석 자료 기준의 설명을 표시해요.')
      return []
    }
    const reasons = []
    for (const pick of data.picks) {
      if (!pick || !Number.isInteger(pick.index) || pick.index < 0 || pick.index >= top.length || typeof pick.reason !== 'string') continue
      reasons[pick.index] = pick.reason
    }
    if (!reasons.filter(Boolean).length) onStatus?.('AI 추천 이유가 비어 있어 좌석 자료 기준의 설명을 표시해요.')
    return reasons
  } catch {
    if (!signal?.aborted) onStatus?.('AI 추천 이유 응답을 받지 못해 좌석 자료 기준의 설명을 표시해요.')
    return []
  }
}
