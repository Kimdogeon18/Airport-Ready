import { useState } from 'react'
import { CABIN_LABELS } from '../../../viewer/seatTraits.js'
import SeatMap from './SeatMap.jsx'

const cabinOrder = ['Y', 'V', 'C', 'F']

export default function PublishedSeatMap({ layouts, aircraftKnown, bookingUrl, selectedLayoutId, onUseLayout }) {
  const [layoutId, setLayoutId] = useState(selectedLayoutId || layouts[0].id)
  const [cabin, setCabin] = useState('')
  const layout = layouts.find(({ id }) => id === layoutId) || layouts[0]
  const availableCabins = cabinOrder.filter((code) => layout.rows.some((row) => row[1] === code))
  const activeCabin = availableCabins.includes(cabin) ? cabin : ''

  return (
    <>
      <h3>{layout.airline} 좌석표</h3>
      {layouts.length > 1 && (
        <p className="field-help">
          {aircraftKnown
            ? '운항 정보만으로 좌석 배치를 확정하기 어려워요. 후보 배치도를 비교할 수 있어요.'
            : '운항 정보에 기종이 아직 없어요. 항공사가 공개한 기종별 좌석표를 비교할 수 있어요.'}
        </p>
      )}
      <div className="seat-preview-controls">
        {layouts.length > 1 ? (
          <label>
            둘러볼 좌석표
            <select value={layout.id} onChange={(event) => setLayoutId(event.target.value)}>
              {layouts.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
            </select>
          </label>
        ) : <strong>{layout.title}</strong>}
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
      {onUseLayout && (
        <div className="actions seat-preview-actions">
          <button className="button" type="button" onClick={() => onUseLayout(layout.id)}>이 배치로 추천받기</button>
          <span className="field-help">예약 화면의 좌석표와 일치하는지 확인해 주세요.</span>
        </div>
      )}
      <SeatMap key={layout.id + ':' + activeCabin} layout={layout} cabin={activeCabin} />
      <p className="field-help seat-preview-note">
        예약 가능한 좌석은 항공사의 예약 내역에서 확인하세요.
        {bookingUrl && <> <a href={bookingUrl} target="_blank" rel="noopener noreferrer">항공사 예약 내역</a></>}
      </p>
    </>
  )
}
