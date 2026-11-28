import Icon from '../components/Icon.jsx'
import DepartureForm from '../departure/DepartureForm.jsx'
import { incheonDepartureTerminal } from './airportDirectory.js'
import './DeparturePlan.css'

export default function DeparturePlan({ flight, search, onCalculated }) {
  const airport = flight?.departure_name
    ? flight.departure_name + ' (' + flight.departure_airport + ')'
    : flight?.departure_airport
  const hasChoices = search?.flights.length > 1
  const isIncheon = flight?.departure_airport === 'ICN'
  const departureTerminal = isIncheon ? incheonDepartureTerminal(flight.terminal) : null
  const airportLocation = isIncheon ? departureTerminal : flight?.terminal
  const canCalculate = flight?.departure_airport && flight.scheduled_departure && search?.departure_date
    && flight.source !== 'saved' && !flight.status?.includes('결항')

  return (
    <div className="departure-plan">
      <section className="departure-airport" aria-labelledby="departure-airport-name">
        <span className="icon-wrap"><Icon name="plane" /></span>
        <div>
          <p>가는 공항</p>
          <h2 id="departure-airport-name">
            {flight ? [airport, airportLocation].filter(Boolean).join(' · ') : hasChoices ? '이용할 항공편을 선택하세요' : '등록된 항공편이 없어요'}
          </h2>
          {flight && (
            <p className="muted">
              {[search.flightNumber, search.departure_date, flight.scheduled_departure].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
        <a className="button secondary departure-register" href={flight || hasChoices ? '#result' : '#flight'}>
          {flight ? '항공편 정보 보기' : hasChoices ? '항공편 선택하기' : '항공편 등록하기'}
        </a>
      </section>

      {canCalculate ? (
        <DepartureForm flight={flight} departureTerminal={departureTerminal} departureDate={search.departure_date} onCalculated={onCalculated} />
      ) : (
        flight && <p className="field-help">{flight.source === 'saved'
          ? '최신 항공편 정보를 다시 조회하면 출발시간을 계산할 수 있어요.'
          : '이 항공편의 출발시간을 계산할 수 없어요.'}</p>
      )}
    </div>
  )
}
