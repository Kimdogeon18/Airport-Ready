import { useState } from 'react'
import { CABIN_LABELS } from '../../../viewer/seatTraits.js'
import SeatMap from './SeatMap.jsx'

const cabinOrder = ['Y', 'V', 'C', 'F']

export function CommonSeatMap({ layout }) {
  const patterns = new Map()
  for (const [, cabin, groups] of layout.rows) {
    const shape = groups.map((group) => group.replace(/[A-Z]/g, 'x'))
    patterns.set(`${cabin}:${shape.join('/')}`, { cabin, shape })
  }

  return (
    <>
      <h3>공통 좌석 배열</h3>
      <ul className="common-seat-patterns">
        {[...patterns].map(([key, { cabin, shape }]) => (
          <li key={key}>
            <strong>{CABIN_LABELS[cabin]} · {shape.map((group) => group.replaceAll('.', '').length).filter(Boolean).join('–')}</strong>
            <span className="seat-pattern-row" aria-hidden="true">
              {shape.map((group, index) => (
                <span className="seat-pattern-group" key={index}>
                  {[...group].map((position, seatIndex) => (
                    <span className="seat-pattern-seat" data-gap={position === '.' || undefined} key={seatIndex} />
                  ))}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <p className="field-help seat-preview-note">실제 좌석 번호와 예약 가능 여부는 항공사 예약 내역에서 확인하세요.</p>
    </>
  )
}

export default function PublishedSeatMap({ layout, bookingUrl }) {
  const [cabin, setCabin] = useState('')
  const availableCabins = cabinOrder.filter((code) => layout.rows.some((row) => row[1] === code))
  const activeCabin = availableCabins.includes(cabin) ? cabin : ''

  return (
    <>
      <h3>{layout.airline} 좌석표</h3>
      <div className="seat-preview-controls">
        <strong>{layout.title}</strong>
        {availableCabins.length > 1 && (
          <label>
            배치도 좌석 등급
            <select value={activeCabin} onChange={(event) => setCabin(event.target.value)}>
              <option value="">모든 등급</option>
              {availableCabins.map((code) => <option key={code} value={code}>{CABIN_LABELS[code]}</option>)}
            </select>
          </label>
        )}
      </div>
      <SeatMap key={layout.id + ':' + activeCabin} layout={layout} cabin={activeCabin} />
      <p className="field-help seat-preview-note">
        예약 가능한 좌석은 항공사의 예약 내역에서 확인하세요.
        {bookingUrl && <> <a href={bookingUrl} target="_blank" rel="noopener noreferrer">항공사 예약 내역</a></>}
      </p>
    </>
  )
}
