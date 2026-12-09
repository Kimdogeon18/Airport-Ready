import { airlines } from '../airlines.js'
import Icon from '../components/Icon.jsx'
import Panel from '../components/Panel.jsx'
import SaveTripButton from '../alerts/SaveTripButton.jsx'
import { flightKey } from '../tripSession.js'
import { airportGuideFor } from './airportDirectory.js'
import { flightAvailabilityNotice } from '../flightApi.js'
import './FlightResult.css'

const sources = {
  incheon: '인천공항 운항 정보',
  realtime: '한국공항공사 운항 정보',
  schedule: '정기 운항 스케줄',
  saved: '저장한 항공편 정보',
}

function FlightDetails({ flight, searchedNumber, departureDate, ticket, onSelect }) {
  const airline = airlines.find(({ code }) => code === flight.flight_number.slice(0, 2))
  const airport = airportGuideFor(flight)
  const details = [
    ['출발일', departureDate],
    ['예정 출발 · 한국시간', flight.scheduled_departure || '미확인'],
    ['변경 출발', flight.estimated_departure !== flight.scheduled_departure ? flight.estimated_departure : null],
    ['운항 상태', flight.status],
    ['항공기 기종', flight.aircraft_type],
    ['기체 등록번호', flight.aircraft_registration || (flight.source === 'incheon' || flight.source === 'realtime' ? '미제공' : null)],
    ['운항 정보 표기', flight.flight_number !== searchedNumber ? flight.flight_number : null],
    ['실제 운항편', flight.operating_flight],
  ].filter(([, value]) => value)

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
            <div><dt>출발 터미널</dt><dd>{flight.terminal || airport.location || '미확인'}</dd></div>
            <div><dt>탑승구</dt><dd>{flight.gate || '미확인'}</dd></div>
            <div className="flight-ticket-counter"><dt>체크인 카운터</dt><dd>{flight.check_in || '미확인'}</dd></div>
            {ticket && !onSelect && <div><dt>항공권 좌석</dt><dd>{ticket.seat || '미확인'}</dd></div>}
          </dl>
        </div>
      </div>
      <div className="flight-result-footer">
        <div className="flight-result-source">
          {sources[flight.source] && <p>{sources[flight.source]}</p>}
          {flightAvailabilityNotice(flight) && <p className="field-help">{flightAvailabilityNotice(flight)}</p>}
          {ticket && flightAvailabilityNotice(flight) && <p className="field-help">전자 항공권은 편명·출발일·좌석 번호를 읽고, 기체번호와 탑승구는 운항 정보에서 확인해요.</p>}
          {flight.source === 'schedule' && <p>정기 스케줄이에요. 출발 당일 변경 시각과 배정된 탑승구를 확인하세요.</p>}
          {flight.source === 'saved' && <p>최신 운항 정보를 확인하지 못했어요. 변경 시각과 탑승구는 항공사에서 확인하세요.</p>}
        </div>
        <div className="actions">
          {onSelect
            ? <button className="button" type="button" onClick={onSelect}>이 항공편 선택</button>
            : <a className="button" href="#seats">좌석 안내 보기</a>}
          {flight.source === 'saved'
            ? <a className="button secondary" href="#trips">내 항공편 보기</a>
            : <SaveTripButton flight={flight} departureDate={departureDate} />}
        </div>
      </div>
    </article>
  )
}

export default function FlightResult({ search, onSelect }) {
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
            ticket={search.ticket}
            onSelect={search.flights.length > 1 ? () => onSelect(index) : undefined}
          />
        ))}
      </div>
      <div className="actions"><a className="button secondary" href="#flight">다른 항공편 조회</a></div>
    </>
  )
}
