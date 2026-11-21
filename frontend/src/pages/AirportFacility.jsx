import { useState } from 'react'
import Panel from '../components/Panel.jsx'
import AirportCheckIn from './AirportCheckIn.jsx'
import AirportFloorMap from './AirportFloorMap.jsx'
import AirportIndoorMap from './AirportIndoorMap.jsx'
import AirportTrip from './AirportTrip.jsx'
import AirportSecurity from './AirportSecurity.jsx'
import { airportAssignments, airportGuideFor } from './airportDirectory.js'
import { incheonCounterZones } from './incheonCounterZones.js'
import './AirportGuide.css'

const linkLabels = {
  'check-in': '공식 체크인 안내',
  security: '공식 출국장 현황',
  gate: '공식 탑승구 안내',
  facilities: '공식 편의시설 안내',
}

function OfficialLink({ href, children, secondary = false }) {
  return (
    <a className={secondary ? 'button secondary' : 'button'} href={href} target="_blank" rel="noreferrer">
      {children} <span aria-hidden="true">↗</span>
    </a>
  )
}

export default function AirportFacility({ flight, search, facility }) {
  const [floorPlanFailed, setFloorPlanFailed] = useState(false)
  const [mapZoomed, setMapZoomed] = useState(false)
  const airport = flight && airportGuideFor(flight)
  const assignments = airportAssignments(flight)
  const assignment = assignments[facility]
  const floorPlan = airport?.floorPlan && ['check-in', 'security'].includes(facility)
  const officialGuide = airport?.[facility]
  const isIncheon = flight?.departure_airport === 'ICN'
  const securityMap = facility === 'security'
  const counterZones = facility === 'check-in' && floorPlan ? incheonCounterZones(airport.terminal, assignment) : []
  const hasGateNumber = /^\d{1,3}[a-z]?$/i.test(String(assignment ?? '').trim())
  const showIndoorMap = isIncheon && (facility === 'facilities'
    ? airport.indoorMap
    : facility === 'gate' && (airport.boardingMap || hasGateNumber))
  const mapLabel = airport?.floorPlan ? '공식 3층 안내도' : '공식 출국 절차 안내'

  return (
    <>
      <AirportTrip flight={flight} search={search} />
      {flight && (
        <>
          {facility === 'check-in' && <AirportCheckIn flight={flight} airport={airport} />}
          {facility === 'gate' && (
            <Panel title="배정된 탑승구">
              {assignment ? (
                <p className="airport-assignment">{assignment}</p>
              ) : (
                <p className="muted">조회 결과에 배정 정보가 없어요. 항공사나 공항 전광판에서 확인하세요.</p>
              )}
              {airport.boardingLocation === '탑승동' && (
                <p className="muted">제1여객터미널에서 출국 수속을 마친 뒤 셔틀트레인으로 탑승동으로 이동하세요.</p>
              )}
            </Panel>
          )}
          {facility === 'security' && <AirportSecurity flight={flight} airport={airport} />}
          {showIndoorMap ? (
            <AirportIndoorMap airport={airport} facility={facility} flight={flight} />
          ) : !isIncheon && airport.map ? (
            <AirportFloorMap airport={airport} facility={facility} flight={flight} />
          ) : airport.map ? (
            <Panel title={floorPlan ? `${airport.location} 3층 ${securityMap ? '출국장 위치' : '안내도'}` : '공항 지도와 시설 정보'}>
              {floorPlan && !floorPlanFailed && (
                <>
                  <div className="airport-counter-toolbar">
                    <p className="muted">{securityMap
                      ? '혼잡도에 표시된 출국장 번호를 아래 안내도에서 찾으세요.'
                      : counterZones.length ? `파란색으로 표시된 ${counterZones.map(({ zone }) => zone).join(', ')} 구역으로 가세요.`
                        : '배정된 구역은 위의 카운터 안내와 공항 전광판에서 확인하세요.'}</p>
                    <button type="button" className="button secondary" onClick={() => setMapZoomed(!mapZoomed)}>
                      {mapZoomed ? '전체 지도 보기' : securityMap ? '출국장 안내도 확대' : '체크인 안내도 확대'}
                    </button>
                  </div>
                  <div className={mapZoomed ? 'airport-map-viewport is-zoomed' : 'airport-map-viewport'}
                    tabIndex={mapZoomed ? 0 : undefined} aria-label={mapZoomed ? `확대된 ${securityMap ? '출국장' : '체크인'} 안내도` : undefined}>
                    <a className="airport-floor-plan" href={airport.map} target="_blank" rel="noreferrer">
                      <span className="airport-floor-plan-image">
                        <img
                          src={airport.floorPlan}
                          alt={`${airport.location} 3층 체크인 카운터와 출국장 배치도`}
                          onError={() => setFloorPlanFailed(true)}
                        />
                        {counterZones.map(({ zone, left, top }) => (
                          <span key={zone} className="airport-counter-zone" style={{ left, top }} aria-hidden="true">{zone}</span>
                        ))}
                      </span>
                    </a>
                  </div>
                </>
              )}
              <div className="actions">
                <OfficialLink href={officialGuide || airport.map}>{officialGuide ? linkLabels[facility] : mapLabel}</OfficialLink>
                {officialGuide && officialGuide !== airport.map && (
                  <OfficialLink href={airport.map} secondary>{mapLabel}</OfficialLink>
                )}
              </div>
              {isIncheon && !airport.terminal && (facility !== 'gate' || !airport.boardingLocation) && (
                <p className="muted">출발 터미널이 확인되면 해당 터미널의 지도를 볼 수 있어요.</p>
              )}
            </Panel>
          ) : (
            <Panel title="공항 지도">
              <p className="muted">이 공항의 공식 지도 링크는 아직 연결되어 있지 않아요.</p>
            </Panel>
          )}
        </>
      )}
      <div className="actions">
        <a className="button secondary" href="#airport">공항 안내로 돌아가기</a>
      </div>
    </>
  )
}
