import Panel from '../components/Panel.jsx'
import { publishedCounter } from './carrierCounters.js'

export default function AirportCheckIn({ flight, airport }) {
  const counter = String(flight.check_in ?? '').trim()
  const hasCounter = Boolean(counter && !/^[-–—]+$/.test(counter))
  const counterLabels = /^[A-Z](?:[ ,/]+[A-Z])+$/i.test(counter)
    ? [...new Set(counter.toUpperCase().split(/[ ,/]+/))]
    : [counter]
  const location = airport.floorPlan
    ? `${airport.location} 3층 일반구역`
    : [airport.name, airport.checkInLocation || airport.location].filter(Boolean).join(' · ')
  const localGuide = airport.checkInGuide
  const carrier = publishedCounter(flight, airport.flightType)

  return (
    <Panel title="체크인 위치">
      <div className="airport-check-in-summary">
        <div>
          <p className="muted">{[flight.airline, flight.flight_number].filter(Boolean).join(' · ')}</p>
          <p className="airport-check-in-location">{location}</p>
        </div>
        <div>
          <h3>{hasCounter ? '배정된 카운터' : carrier?.zone ? '항공사 안내 구역' : '카운터 번호 확인'}</h3>
          {hasCounter ? (
            <ul className="airport-counter-labels" aria-label="배정된 체크인 카운터">
              {counterLabels.map((label) => <li key={label}>{label}</li>)}
            </ul>
          ) : carrier?.zone ? (
            <>
              <p><strong>{carrier.name} · {carrier.zone}</strong></p>
              <p className="muted">당일 배정 번호는 출발층 전광판에서 확인하세요.</p>
            </>
          ) : <p>{localGuide
            ? '현재 연결된 운항 정보에는 항공편별 카운터 번호가 없어요. 위 수속층으로 이동해 전광판에서 확인하세요.'
            : '현재 조회 결과에 카운터 정보가 없어요.'}</p>}
        </div>
      </div>
      {!localGuide && (
        <p className="muted">
          {hasCounter && airport.floorPlan
            ? '아래 3층 안내도에서 카운터 구역을 찾아보세요. 공항에 도착하면 출발층 전광판에서 배정을 확인할 수 있어요.'
            : '공항 출발층 전광판에서 항공편명으로 체크인 카운터를 확인하세요.'}
        </p>
      )}
      {(localGuide || carrier) && (
        <div className="actions">
          {carrier && <a className="button secondary" href={carrier.url} target="_blank" rel="noreferrer">
            {carrier.name} 카운터 안내
          </a>}
          {localGuide && <a className="button secondary" href={localGuide} target="_blank" rel="noreferrer">
            공항 탑승수속 안내
          </a>}
        </div>
      )}
    </Panel>
  )
}
