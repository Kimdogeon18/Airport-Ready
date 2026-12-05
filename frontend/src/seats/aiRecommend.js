import { rankCandidates, scoreWeights, selectRecommendations } from './seatScoring.js'

export const USE_AI = true
const PICKS = 3

export async function recommendTop3({ layout, cabin, pattern, requests, location, scoreOrder, signal, onLocal }) {
  const weights = scoreWeights(scoreOrder)
  const { candidates, complete } = rankCandidates(layout, cabin, pattern, requests, location, weights)
  const byScore = selectRecommendations(candidates, PICKS)
  const searchNote = complete ? '' : '탐색 범위 안에서 높은 점수의 후보를 골랐어요. 전체 최적 순위는 미확정이에요.'
  const fallback = (note) => ({ candidates: byScore, note: [searchNote, note].filter(Boolean).join(' ') })
  if (!candidates.length) return fallback('')
  onLocal?.(fallback(''))
  if (!USE_AI) return fallback('로직 기반 추천이에요.')
  const timeout = AbortSignal.timeout(50000)
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout
  try {
    const config = await fetch('/api/seat-recommendations/ai/config', { signal: requestSignal, cache: 'no-store' })
    if (config.status === 404) return fallback('AI 검토 서버를 업데이트해야 해요. 로직 추천을 표시해요.')
    if (!config.ok) return fallback('AI 설정 상태를 확인하지 못해 로직 추천을 표시해요.')
    const settings = await config.json()
    if (settings.configured === false) return fallback('Claude 키를 설정하고 서버를 다시 시작하면 AI 검토를 사용할 수 있어요.')
    if (settings.configured !== true) return fallback('AI 설정 응답을 확인하지 못해 로직 추천을 표시해요.')
    const response = await fetch('/api/seat-recommendations/ai', {
      method: 'POST', signal: requestSignal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passengers: requests, weights,
        candidates: candidates.map(({ seats, score, parts, zone }) => ({ seats, score, parts, zone })),
      }),
    })
    const data = await response.json()
    if (!response.ok) return fallback(typeof data?.detail === 'string'
      ? data.detail + ' 로직 추천을 유지해요.' : 'AI 검토 서버에 오류가 있어 로직 추천을 유지해요.')
    if (!Array.isArray(data?.picks)) throw new Error('Invalid review')
    const picked = []
    const used = new Set()
    for (const pick of data.picks) {
      if (!Number.isInteger(pick.index) || !candidates[pick.index] || used.has(pick.index)) continue
      used.add(pick.index)
      picked.push({ ...candidates[pick.index], reason: typeof pick.reason === 'string' ? pick.reason : '', ai: true })
    }
    if (!picked.length) throw new Error('Empty review')
    for (const candidate of candidates) {
      if (!picked.some((item) => item.seats.join() === candidate.seats.join())) picked.push(candidate)
    }
    return { candidates: selectRecommendations(picked, PICKS), note: searchNote }
  } catch (error) {
    if (signal?.aborted) throw error
    return fallback('AI 검토를 완료하지 못해 로직의 점수 순으로 보여 드려요.')
  }
}
