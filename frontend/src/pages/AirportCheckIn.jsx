import Panel from '../components/Panel.jsx'

export default function AirportCheckIn({ flight, airport }) {
  const counter = String(flight.check_in ?? '').trim()
  const hasCounter = Boolean(counter && !/^[-–—]+$/.test(counter))
  const counterLabels = /^[A-Z](?:[ ,/]+[A-Z])+$/i.test(counter)
    ? [...new Set(counter.toUpperCase().split(/[ ,/]+/))]
    : [counter]
  const location = airport.floorPlan
    ? `${airport.location} 3층 일반구역`
    : [airport.name, airport.location].filter(Boolean).join(' · ')

  return (
    <Panel title="체크인 위치">
      <div className="airport-check-in-summary">
        <div>
          <p className="muted">{[flight.airline, flight.flight_number].filter(Boolean).join(' · ')}</p>
          <p className="airport-check-in-location">{location}</p>
        </div>
        <div>
          <h3>배정된 카운터</h3>
          {hasCounter ? (
            <ul className="airport-counter-labels" aria-label="배정된 체크인 카운터">
              {counterLabels.map((label) => <li key={label}>{label}</li>)}
            </ul>
          ) : <p>현재 조회 결과에 카운터 정보가 없어요.</p>}
        </div>
      </div>
      <p className="muted">
        {hasCounter && airport.floorPlan
          ? '아래 3층 안내도에서 카운터 구역을 찾아보세요. 공항에 도착하면 출발층 전광판에서 배정을 확인할 수 있어요.'
          : '공항 출발층 전광판에서 항공편명으로 체크인 카운터를 확인하세요.'}
      </p>
    </Panel>
  )
}
