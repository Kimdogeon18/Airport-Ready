// 좌석 추천 1·2·3위 (담당: 이윤성).
// seatScoring.js 가 조건을 지키고 피하고 싶은 자리를 뺀 조합을 찾아 순위를 매긴다. AI 는 쓰지 않는다.
import { DISLIKES, findCandidates } from './seatScoring.js'

const PICKS = 3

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
