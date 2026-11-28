// 실험: 좌석 추천 후보 3개 (담당: 이윤성).
// 1) seatScoring.js 가 조건을 지키는 조합을 찾아 점수 순으로 후보를 만든다 (계산은 코드가 한다: 매번 같고 설명 가능).
// 2) Claude API 가 상위 후보 중 3개를 골라 순서를 정하고 이유를 쓴다. 서버 쪽은 backend/app/ai_seats.py.
// AI 를 못 쓰거나 USE_AI 가 false 면 점수 순 상위 3개를 보여 준다.
import { findCandidates, scoreWeights } from './seatScoring.js'

export const USE_AI = true
const PICKS = 3

export async function recommendTop3({ layout, cabin, pattern, requests, location, scoreOrder }) {
  const weights = scoreWeights(scoreOrder)
  const candidates = findCandidates(layout, cabin, pattern, requests, location, weights)
  const byScore = candidates.slice(0, PICKS)
  if (!candidates.length) return { candidates: [] }
  if (!USE_AI) return { candidates: byScore }
  let response
  try {
    response = await fetch('/api/seat-recommendations/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passengers: requests, weights,
        candidates: candidates.map(({ seats, score, parts }) => ({ seats, score, parts })),
      }),
    })
  } catch {
    return { candidates: byScore, note: 'AI 서버에 연결하지 못해 점수 순으로 보여 드려요.' }
  }
  const data = await response.json().catch(() => null)
  if (!response.ok || !Array.isArray(data?.picks)) {
    const why = typeof data?.detail === 'string' ? data.detail + ' ' : ''
    return { candidates: byScore, note: why + '점수 순으로 보여 드려요.' }
  }
  // AI 가 고른 순서대로, 모자라면 점수 순으로 채운다
  const picked = data.picks.map(({ index, reason }) => ({ ...candidates[index], reason, ai: true }))
  for (const candidate of candidates) {
    if (picked.length >= PICKS) break
    if (!picked.some((p) => p.seats.join() === candidate.seats.join())) picked.push(candidate)
  }
  return { candidates: picked.slice(0, PICKS) }
}
