import { hasSeatTrait } from '../../../viewer/seatTraits.js'

// 생성형 AI 설명과 구분해서 표시하는, 좌석 자료만으로 확인 가능한 안내.
export function describeCandidate(layout, candidate) {
  const positions = [['window', '창가'], ['aisle', '통로'], ['middle', '가운데']]
    .map(([key, label]) => {
      const count = candidate.seats.filter((id) => hasSeatTrait(layout.seats[id], key)).length
      return count ? `${label} ${count}석` : ''
    }).filter(Boolean).join(' · ')
  const sameRow = new Set(candidate.example.map((block) => block.row.joinKey)).size === 1
  const placement = candidate.seats.length > 1 ? sameRow ? '같은 열에 배치했어요.' : '여러 열에 나눠 배치했어요.' : ''
  const legroom = candidate.seats.every((id) => hasSeatTrait(layout.seats[id], 'extra_legroom'))
  return [positions && positions + ' 조합이에요.', placement,
    legroom ? '모든 좌석에 엑스트라 레그룸 표시가 있어요.' : ''].filter(Boolean).join(' ')
}
