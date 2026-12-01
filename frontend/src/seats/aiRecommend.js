// 좌석 추천 후보 3개 (담당: 이윤성).
// 1) seatScoring.js 가 조건을 지키고 피하고 싶은 자리를 뺀 조합을 찾아, 좌석마다 점수(선호 − 비선호 감점 + 가점)를 매긴다.
// 2) 추천 3개와 순서는 코드 점수 순으로 정한다 (AI 는 고르지 않는다).
// 3) Claude API 는 그 3개 각각의 이유 문장만 좌석별 내역을 근거로 쓴다. 서버 쪽은 backend/app/ai_seats.py.
// AI 를 못 쓰거나 USE_AI 가 false 면 이유 없이 같은 3개를 보여 준다.
import { DISLIKES, findCandidates, scoreWeights } from './seatScoring.js'

export const USE_AI = true
const PICKS = 3

export async function recommendTop3({ layout, cabin, pattern, requests, location, scoreOrder, avoid = [] }) {
  const weights = scoreWeights(scoreOrder)
  let candidates = findCandidates(layout, cabin, pattern, requests, location, weights, new Set(avoid))
  let relaxed = ''
  if (!candidates.length && avoid.length) {
    // 피하고 싶은 자리를 다 빼면 조합이 없을 때: 빼지 않고 감점만 해서 다시 찾는다
    candidates = findCandidates(layout, cabin, pattern, requests, location, weights)
    if (candidates.length) relaxed = `피하고 싶은 자리(${avoid.map((key) => DISLIKES[key].label).join(', ')})를 모두 빼면 조합이 없어서, 빼지 않고 감점만 했어요. `
  }
  const byScore = candidates.slice(0, PICKS)
  if (!candidates.length) return { candidates: [] }
  if (!USE_AI) return { candidates: byScore, note: relaxed || undefined }
  let response
  try {
    response = await fetch('/api/seat-recommendations/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passengers: requests, weights,
        avoid: relaxed ? [] : avoid,
        candidates: byScore.map(({ seats, score, parts, details, split }) => ({ seats, score, parts, split,
          details: details.map(({ seat, position, score: s, minus, plus }) => ({ seat, position, score: s, notes: [...minus, ...plus] })) })),
      }),
    })
  } catch {
    return { candidates: byScore, note: relaxed + 'AI 서버에 연결하지 못해 점수 순으로 보여 드려요.' }
  }
  const data = await response.json().catch(() => null)
  if (!response.ok || !Array.isArray(data?.picks)) {
    const why = typeof data?.detail === 'string' ? data.detail + ' ' : ''
    return { candidates: byScore, note: relaxed + why + '점수 순으로 보여 드려요.' }
  }
  // 순서는 그대로 두고 이유만 붙인다
  const reasons = new Map(data.picks.map(({ index, reason }) => [index, reason]))
  return {
    candidates: byScore.map((candidate, index) => reasons.has(index) ? { ...candidate, reason: reasons.get(index), ai: true } : candidate),
    note: relaxed || undefined,
  }
}
