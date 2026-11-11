import { useState } from 'react'
import Panel from '../components/Panel.jsx'
import AirportCheckIn from './AirportCheckIn.jsx'
import AirportFloorMap from './AirportFloorMap.jsx'
import AirportIndoorMap from './AirportIndoorMap.jsx'
import AirportTrip from './AirportTrip.jsx'
import AirportSecurity from './AirportSecurity.jsx'
import { airportAssignments, airportGuideFor } from './airportDirectory.js'
import './AirportGuide.css'

const linkLabels = {
  'check-in': '공식 체크인 안내',
  security: '공식 출국장 현황',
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
  const airport = flight && airportGuideFor(flight)
  const assignments = airportAssignments(flight)
  const assignment = assignments[facility]
  const floorPlan = airport?.floorPlan && ['check-in', 'security'].includes(facility)
  const officialGuide = airport?.[facility]
  const isIncheon = flight?.departure_airport === 'ICN'
  const showIndoorMap = airport?.indoorMap && ['facilities', 'gate'].includes(facility)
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
              {flight.terminal === '탑승동' && (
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
            <Panel title={floorPlan ? `${airport.location} 3층 안내도` : '공항 지도와 시설 정보'}>
              {floorPlan && !floorPlanFailed && (
                <a className="airport-floor-plan" href={airport.map} target="_blank" rel="noreferrer">
                  <img
                    src={airport.floorPlan}
                    alt={`${airport.location} 3층 체크인 카운터와 출국장 배치도`}
                    onError={() => setFloorPlanFailed(true)}
                  />
                </a>
              )}
              <div className="actions">
                <OfficialLink href={officialGuide || airport.map}>{officialGuide ? linkLabels[facility] : mapLabel}</OfficialLink>
                {officialGuide && officialGuide !== airport.map && (
                  <OfficialLink href={airport.map} secondary>{mapLabel}</OfficialLink>
                )}
              </div>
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
