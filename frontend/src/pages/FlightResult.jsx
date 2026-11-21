import { useEffect, useState } from 'react'
import Panel from '../components/Panel.jsx'
import SaveTripButton from '../alerts/SaveTripButton.jsx'
import FlightLayoutPicker from '../seats/FlightLayoutPicker.jsx'
import { layoutsForFlight, loadSeatLayouts } from '../seats/seatLayouts.js'
import './FlightResult.css'

const sources = {
  incheon: '인천공항 운항 정보',
  realtime: '한국공항공사 운항 정보',
  schedule: '정기 운항 스케줄',
}

function FlightDetails({ flight, searchedNumber, departureDate, onSelect, layouts, layoutControls }) {
  const [saving, setSaving] = useState(false)
  const flightLayouts = layouts && flight.aircraft_type
    ? layoutsForFlight(layouts, flight, layoutControls.selection)
    : null
  const details = [
    ['운항 정보 표기', flight.flight_number !== searchedNumber ? flight.flight_number : null],
    ['예정 출발', flight.scheduled_departure],
    ['변경 출발', flight.estimated_departure !== flight.scheduled_departure ? flight.estimated_departure : null],
    ['운항 상태', flight.status],
    ['출발 터미널', flight.terminal],
    ['체크인 카운터', flight.check_in],
    ['탑승구', flight.gate],
    ['항공기 기종', flight.aircraft_type],
    ['실제 운항편', flight.operating_flight],
  ].filter(([, value]) => value)

  return (
    <article className="flight-result">
      <header className="flight-result-heading">
        <h2>{searchedNumber}{flight.airline && ' · ' + flight.airline}</h2>
        <span>{sources[flight.source]}</span>
      </header>
      <p className="flight-result-route">
        {flight.departure_name && flight.departure_name + ' '}
        {flight.departure_airport} <span aria-hidden="true">→</span>{' '}
        {flight.arrival_name || flight.arrival_airport || '도착 공항 미확인'}
        {flight.arrival_name && flight.arrival_airport && ' (' + flight.arrival_airport + ')'}
      </p>
      {details.length > 0 && (
        <dl className="flight-result-details">
          {details.map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
      )}
      {flight.source === 'schedule' && <p className="field-help">스케줄 기준이에요. 변경 시각과 탑승구는 항공사에서 확인하세요.</p>}
      <FlightLayoutPicker flightLayouts={flightLayouts} onSelect={layoutControls.onSelect} disabled={saving} />
      <div className="actions">
        {onSelect && <button className="button" type="button" onClick={onSelect}>이 항공편 선택</button>}
        <SaveTripButton flight={flight} departureDate={departureDate}
          onSaved={layoutControls.onSaved} onSaving={setSaving} />
      </div>
    </article>
  )
}

export default function FlightResult({ search, onSelect, layoutControls }) {
  const [layouts, setLayouts] = useState(null)
  const hasAircraft = Boolean(search?.flights.some((flight) => flight.aircraft_type))
  useEffect(() => {
    if (hasAircraft) loadSeatLayouts().then(setLayouts).catch(() => {})
  }, [hasAircraft])
  if (!search || search.flights.length === 0) {
    return (
      <Panel title={search ? '조건에 맞는 항공편을 찾지 못했어요' : '조회한 항공편이 없어요'}>
        {search && <p className="field-help">{search.flightNumber} · {search.departure_date}</p>}
        <a className="button" href="#flight">항공편 조회로 돌아가기</a>
      </Panel>
    )
  }

  return (
    <>
      <p className="field-help">출발일 {search.departure_date} · 출발 시각은 한국시간 기준</p>
      {search.flights.length > 1 && <p className="field-help">이용할 항공편을 선택하세요.</p>}
      <div className="flight-result-list">
        {search.flights.map((flight, index) => (
          <FlightDetails
            key={[search.departure_date, flight.flight_number, flight.departure_airport, flight.arrival_airport, flight.scheduled_departure].join('-')}
            flight={flight}
            searchedNumber={search.flightNumber}
            departureDate={search.departure_date}
            layouts={layouts}
            layoutControls={layoutControls(flight)}
            onSelect={search.flights.length > 1 ? () => onSelect(index) : undefined}
          />
        ))}
      </div>
      <div className="actions"><a className="button secondary" href="#flight">다른 항공편 조회</a></div>
    </>
  )
}
