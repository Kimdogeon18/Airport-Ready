import { useState } from 'react'
import { CABIN_LABELS } from '../../../viewer/seatTraits.js'
import SeatMap from './SeatMap.jsx'

const cabinOrder = ['Y', 'V', 'C', 'F']

export default function PublishedSeatMap({ layouts, aircraftKnown, bookingUrl }) {
  const [layoutId, setLayoutId] = useState(layouts[0].id)
  const [cabin, setCabin] = useState('')
  const layout = layouts.find(({ id }) => id === layoutId) || layouts[0]
  const availableCabins = cabinOrder.filter((code) => layout.rows.some((row) => row[1] === code))
  const activeCabin = availableCabins.includes(cabin) ? cabin : ''

  return (
    <>
      <h3>트리니티항공 좌석표</h3>
      {layouts.length > 1 && (
        <p className="field-help">
          {aircraftKnown
            ? '이 기종에 여러 좌석 배치가 있어요. 아래에서 후보 배치도를 비교할 수 있어요.'
            : '운항 정보에 기종이 아직 없어요. 트리니티항공에 공개된 기종별 좌석표를 볼 수 있어요.'}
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
      <SeatMap key={layout.id + ':' + activeCabin} layout={layout} cabin={activeCabin} />
      <p className="field-help seat-preview-note">
        항공사가 공개한 배치도예요. 실제로 예약할 수 있는 좌석은 트리니티항공의 ‘나의 예약’에서 확인하세요.
        {' '}<a href={bookingUrl} target="_blank" rel="noopener noreferrer">트리니티항공 홈페이지</a>
      </p>
    </>
  )
}
