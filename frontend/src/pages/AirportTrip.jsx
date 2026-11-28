import Icon from '../components/Icon.jsx'
import { airportGuideFor } from './airportDirectory.js'

export default function AirportTrip({ flight, search }) {
  const airport = flight && airportGuideFor(flight)
  const trip = flight && [
    airport.location,
    flight.flight_number,
    search?.departure_date,
  ].filter(Boolean).join(' · ')

  return (
    <div className="airport-guide-trip">
      <span className="icon-wrap"><Icon name="plane" /></span>
      <div>
        <p className="muted">출발 공항</p>
        <h2>{flight ? `${airport.name} (${flight.departure_airport})` : '선택한 항공편이 없어요'}</h2>
        {flight && <p className="muted">{trip}</p>}
      </div>
      {!flight && (
        <a className="button secondary" href={search?.flights.length ? '#result' : '#flight'}>
          {search?.flights.length ? '항공편 선택하기' : '항공편 등록하기'}
        </a>
      )}
    </div>
  )
}
