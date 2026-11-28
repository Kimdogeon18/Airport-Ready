import { useId } from 'react'
import { partyRowKey } from '../../../viewer/party.js'

export function SeatPatternPreview({ layout, match, common, showPassengers = false }) {
  const seatsByRow = new Map()
  for (const { row, ids, people } of match.example) {
    const seats = seatsByRow.get(row.joinKey) || new Map()
    ids.forEach((id, index) => seats.set(id, showPassengers ? people[index] + 1 : ''))
    seatsByRow.set(row.joinKey, seats)
  }

  const rows = layout.rows.filter((row) => seatsByRow.has(partyRowKey(row)))
  return (
    <span className="seat-pattern-preview" aria-hidden="true">
      {rows.map((row, rowIndex) => {
        const [number, , groups, deck] = row
        const rowKey = partyRowKey(row)
        const seats = seatsByRow.get(rowKey)
        return (
          <span className="seat-pattern-row" key={rowKey}>
            <span>{common ? `배치 ${rowIndex + 1}` : `${deck === 2 ? '2층 ' : ''}${number}열`}</span>
            {groups.map((group, groupIndex) => (
              <span className="seat-pattern-group" key={groupIndex}>
                {[...group].map((letter, position) => {
                  const id = number + letter
                  return (
                    <span className="seat-pattern-seat" key={position}
                      data-gap={letter === '.' || undefined}
                      data-chosen={seats.has(id) || undefined}>
                      {common ? seats.get(id) : letter !== '.' && letter}
                    </span>
                  )
                })}
              </span>
            ))}
          </span>
        )
      })}
    </span>
  )
}

export default function SeatPatternCards({ layout, options, chosen, sameRowMatches, common, onSelect }) {
  const cardGroup = useId()
  return (
    <fieldset className="seat-patterns">
      <legend>어떻게 나눠 앉으실래요?</legend>
      <div className="seat-pattern-list">
        {options.map((option) => {
          const active = option.key === chosen?.key
          const sameRowMatch = sameRowMatches?.get(option.key)
          const incompatible = sameRowMatches && !sameRowMatch
          const id = cardGroup + '-' + option.key
          return (
            <button className="seat-pattern-card" type="button" key={option.key}
              aria-labelledby={id} aria-describedby={incompatible ? id + '-limit' : undefined}
              aria-pressed={active} onClick={() => onSelect(option.key)}>
              <strong id={id}>{option.label}</strong>
              <SeatPatternPreview layout={layout} match={sameRowMatch || option.match} common={common} />
              {incompatible && <span className="seat-pattern-limit" id={id + '-limit'}>한 열에 앉기 어려워요</span>}
            </button>
          )
        })}
      </div>
      <p className="field-help">{common
        ? '여러 좌석표에 공통으로 있는 배열이에요. 카드를 고른 뒤 원하는 조건을 선택하세요.'
        : '카드를 고르면 좌석도에 후보가 표시돼요. 예약 가능 여부는 항공사에서 확인하세요.'}</p>
    </fieldset>
  )
}
