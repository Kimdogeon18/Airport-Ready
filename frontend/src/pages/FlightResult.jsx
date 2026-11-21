import { useEffect, useState } from 'react'
import { airlines } from '../airlines.js'
import Icon from '../components/Icon.jsx'
import Panel from '../components/Panel.jsx'
import SaveTripButton from '../alerts/SaveTripButton.jsx'
import { findSeatLayout, layoutsForFlight, loadSeatLayouts } from '../seats/seatLayouts.js'
import { flightKey } from '../tripSession.js'
import './FlightResult.css'

const sources = {
  incheon: '인천공항 운항 정보',
  realtime: '한국공항공사 운항 정보',
  schedule: '정기 운항 스케줄',
  saved: '저장한 항공편 정보',
}

function FlightDetails({ flight, searchedNumber, departureDate, layouts, seatChoice, onSeatLayoutChange, onSelect }) {
  const airline = airlines.find(({ code }) => code === flight.flight_number.slice(0, 2))
  const details = [
    ['출발일', departureDate],
    ['예정 출발 · 한국시간', flight.scheduled_departure || '미확인'],
    ['변경 출발', flight.estimated_departure !== flight.scheduled_departure ? flight.estimated_departure : null],
    ['운항 상태', flight.status],
    ['항공기 기종', flight.aircraft_type],
    ['운항 정보 표기', flight.flight_number !== searchedNumber ? flight.flight_number : null],
    ['실제 운항편', flight.operating_flight],
  ].filter(([, value]) => value)
  const candidates = layouts ? layoutsForFlight(layouts, flight) : null
  const canChoose = candidates?.publishedLayouts.length > 0 && !['aircraft', 'registration'].includes(candidates.basis)
  const selectedLayout = canChoose ? findSeatLayout(candidates.publishedLayouts, seatChoice) : undefined

  return (
    <article className="flight-result">
      <div className="flight-ticket" data-airline={airline?.code}>
        <div className="flight-ticket-main">
          <header className="flight-result-heading">
            <div className="flight-ticket-airline">
              {airline && <img src={import.meta.env.BASE_URL + 'airlines/' + airline.image} alt="" />}
              <h2>{flight.airline || airline?.name || '항공편 정보'}</h2>
            </div>
            <span>조회용 여정</span>
          </header>
          <div className="flight-result-route">
            <div className="flight-ticket-airport">
              <span>출발 공항</span>
              <strong>{flight.departure_airport || '—'}</strong>
              {flight.departure_name && <span>{flight.departure_name}</span>}
            </div>
            <span className="flight-ticket-connector" aria-hidden="true"><Icon name="plane" size={24} /></span>
            <div className="flight-ticket-airport">
              <span>도착 공항</span>
              <strong>{flight.arrival_airport || '—'}</strong>
              {flight.arrival_name && <span>{flight.arrival_name}</span>}
            </div>
          </div>
          <dl className="flight-result-details">
            {details.map(([label, value]) => (
              <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
            ))}
          </dl>
        </div>
        <div className="flight-ticket-stub">
          <dl className="flight-ticket-boarding">
            <div className="flight-ticket-number"><dt>항공편명</dt><dd>{searchedNumber || flight.flight_number}</dd></div>
            <div><dt>출발 터미널</dt><dd>{flight.terminal || '미확인'}</dd></div>
            <div><dt>탑승구</dt><dd>{flight.gate || '미확인'}</dd></div>
            <div className="flight-ticket-counter"><dt>체크인 카운터</dt><dd>{flight.check_in || '미확인'}</dd></div>
          </dl>
        </div>
      </div>
      <div className="flight-result-footer">
        <div className="flight-result-source">
          {sources[flight.source] && <p>{sources[flight.source]}</p>}
          {flight.source === 'schedule' && <p>변경 시각과 탑승구는 항공사에서 확인하세요.</p>}
          {flight.source === 'saved' && <p>최신 운항 정보를 확인하지 못했어요. 변경 시각과 탑승구는 항공사에서 확인하세요.</p>}
        </div>
        {canChoose && (
          <label className="flight-result-layout">
            추천에 사용할 좌석표
            <select value={selectedLayout?.id ?? ''} onChange={(event) => {
              const option = candidates.publishedLayouts.find(({ id }) => id === event.target.value)
              onSeatLayoutChange(option?.layout ?? null)
            }}>
              <option value="">모르겠어요 · 공통 조건으로 추천</option>
              {candidates.publishedLayouts.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
            </select>
          </label>
        )}
        <div className="actions">
          {onSelect && <button className="button" type="button" onClick={onSelect}>이 항공편 선택</button>}
          {flight.source === 'saved'
            ? <a className="button secondary" href="#trips">내 항공편 보기</a>
            : <SaveTripButton flight={flight} departureDate={departureDate}
                seatChoice={selectedLayout?.layout ?? (seatChoice === null ? null : undefined)} />}
        </div>
      </div>
    </article>
  )
}

export default function FlightResult({ search, onSelect, seatChoice, onSeatLayoutChange }) {
  const [layouts, setLayouts] = useState(null)
  const hasFlights = Boolean(search?.flights.length)
  useEffect(() => {
    if (!hasFlights) return
    let active = true
    loadSeatLayouts().then((data) => {
      if (active) setLayouts(data)
    }).catch(() => {
      // The rest of the flight result remains available if the seat data fails to load.
    })
    return () => { active = false }
  }, [hasFlights])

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
      {search.flights.length > 1 && <p className="field-help">이용할 항공편을 선택하세요.</p>}
      <div className="flight-result-list">
        {search.flights.map((flight, index) => (
          <FlightDetails
            key={flightKey(flight, search.departure_date)}
            flight={flight}
            searchedNumber={search.flightNumber}
            departureDate={search.departure_date}
            layouts={layouts}
            seatChoice={seatChoice?.key === flightKey(flight, search.departure_date) ? seatChoice.layout : undefined}
            onSeatLayoutChange={(layout) => onSeatLayoutChange(index, layout)}
            onSelect={search.flights.length > 1 ? () => onSelect(index) : undefined}
          />
        ))}
      </div>
      <div className="actions"><a className="button secondary" href="#flight">다른 항공편 조회</a></div>
    </>
  )
}
