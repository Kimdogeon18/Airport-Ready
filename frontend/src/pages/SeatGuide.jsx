import { useEffect, useMemo, useState } from 'react'
import Panel from '../components/Panel.jsx'
import { fetchFlights } from '../flightApi.js'
import PublishedSeatMap from '../seats/PublishedSeatMap.jsx'
import SeatRecommendation from '../seats/SeatRecommendation.jsx'
import { layoutsForFlight, loadSeatLayouts } from '../seats/seatLayouts.js'
import './SeatGuide.css'

const bookingLinks = {
  KE: 'https://www.koreanair.com/reservation/list',
  TW: 'https://www.trinityairways.com/app/main',
  YP: 'https://www.airpremia.com/a/ko/booking/my-trip',
}

export default function SeatGuide({ flight, search, onFlightUpdate }) {
  const [layouts, setLayouts] = useState(null)
  const [loadError, setLoadError] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshMessage, setRefreshMessage] = useState('')
  const [showSeatMap, setShowSeatMap] = useState(false)
  const [selectedLayoutId, setSelectedLayoutId] = useState(null)
  const flightLayouts = useMemo(
    () => layouts && flight ? layoutsForFlight(layouts, flight) : null,
    [layouts, flight],
  )

  const hasFlight = Boolean(flight)
  useEffect(() => {
    if (!hasFlight) return
    let active = true
    loadSeatLayouts().then((data) => {
      if (active) setLayouts(data)
    }).catch(() => {
      if (active) setLoadError(true)
    })
    return () => { active = false }
  }, [hasFlight])

  async function refreshFlight() {
    setRefreshing(true)
    setRefreshMessage('')
    try {
      const { data } = await fetchFlights(search.flightNumber || flight.flight_number, search.departure_date)
      if (!data) throw new Error('Flight lookup failed')
      const onSameRoute = (candidate) => candidate.departure_airport === flight.departure_airport
        && candidate.arrival_airport === flight.arrival_airport
      const routeFlights = data.flights.filter(onSameRoute)
      const sameTime = routeFlights.filter((candidate) => candidate.scheduled_departure === flight.scheduled_departure)
      const latest = sameTime.length === 1
        ? sameTime[0]
        : routeFlights.length === 1 && search.flights.filter(onSameRoute).length === 1 ? routeFlights[0] : null
      if (!latest) {
        setRefreshMessage('같은 항공편을 확인하지 못했어요. 항공편을 다시 조회해 주세요.')
        return
      }
      if (latest.aircraft_type !== flight.aircraft_type || latest.aircraft_registration !== flight.aircraft_registration) {
        setSelectedLayoutId(null)
      }
      onFlightUpdate(flight, latest)
      setRefreshMessage('최신 운항 정보를 확인했어요.')
    } catch {
      setRefreshMessage('운항 정보를 다시 불러오지 못했어요. 잠시 후 다시 시도해 주세요.')
    } finally {
      setRefreshing(false)
    }
  }

  if (!flight) {
    return (
      <Panel title="이용할 항공편을 먼저 선택하세요">
        <a className="button" href={search?.flights.length ? '#result' : '#flight'}>
          {search?.flights.length ? '항공편 선택하기' : '항공편 조회하기'}
        </a>
      </Panel>
    )
  }

  if (loadError) {
    return <Panel title="좌석 정보를 불러오지 못했어요"><p>페이지를 새로고침해 주세요.</p></Panel>
  }
  if (!flightLayouts) return <p role="status">좌석 정보를 불러오는 중이에요.</p>

  const { airlineCode, basis, layout: automaticLayout, publishedLayouts } = flightLayouts
  const bookingUrl = bookingLinks[airlineCode]
  const canChooseLayout = basis === 'common' || (!automaticLayout && publishedLayouts.length > 0)
  const selectedLayout = canChooseLayout && publishedLayouts.find(({ id }) => id === selectedLayoutId)
  const layout = selectedLayout || automaticLayout
  const common = basis === 'common' && Boolean(automaticLayout) && !selectedLayout
  const canShowSeatMap = canChooseLayout || (airlineCode === 'TW' && publishedLayouts.length > 0)

  return (
    <div className="seat-guide">
      <Panel title="이용할 항공편">
        <div className="seat-flight">
          <div>
            <strong>{flight.flight_number} · {flight.departure_airport} → {flight.arrival_airport || '도착지 미확인'}</strong>
            <p className="field-help">
              {[search?.departure_date, flight.scheduled_departure, flight.airline].filter(Boolean).join(' · ')}
            </p>
          </div>
          <a className="button secondary" href="#result">항공편 정보 보기</a>
        </div>
        {basis === 'registration' ? (
          <p className="field-help">기체 등록번호 {flight.aircraft_registration}로 확인한 배치 · {layout.title}</p>
        ) : basis === 'aircraft' ? (
          <p className="field-help">기종 기준 좌석 배치 · {layout.title}</p>
        ) : selectedLayout ? (
          <p className="field-help">선택한 좌석표 기준 · {selectedLayout.title}</p>
        ) : (
          <div className="seat-layout-notice">
            <strong>{!publishedLayouts.length
              ? '이 항공편에 연결할 수 있는 좌석표가 없어요'
              : flight.aircraft_type
                ? '이 항공편의 정확한 좌석 배치가 아직 확인되지 않았어요'
                : '운항 정보에 항공기 기종이 아직 없어요'}</strong>
            <p className="field-help">{common
              ? '후보에 공통으로 있는 배열로 먼저 추천해요. 예약 화면과 같은 좌석표를 고르면 배치도에서 좌석도 볼 수 있어요.'
              : canChooseLayout
                ? '예약 화면에서 본 좌석표를 찾아 선택하면 좌석 추천을 받을 수 있어요.'
                : '이 항공편의 좌석도는 항공사 예약 내역에서 확인할 수 있어요.'}
            </p>
          </div>
        )}
        <div className="actions">
          {canShowSeatMap ? (
            <button className="button secondary" type="button" aria-expanded={showSeatMap}
              aria-controls="flight-seat-preview" onClick={() => setShowSeatMap((open) => !open)}>
              {showSeatMap ? '좌석표 닫기' : canChooseLayout && !selectedLayout ? '좌석표 비교하기' : '좌석표 보기'}
            </button>
          ) : bookingUrl && (
            <a className="button secondary" href={bookingUrl} target="_blank" rel="noopener noreferrer">
              항공사 좌석표 확인
            </a>
          )}
          {selectedLayout && automaticLayout && (
            <button className="button secondary" type="button" onClick={() => {
              setSelectedLayoutId(null)
              setShowSeatMap(false)
            }}>공통 배치로 돌아가기</button>
          )}
          <button className="button secondary" type="button" disabled={refreshing} onClick={refreshFlight}>
            {refreshing ? '확인 중…' : '운항 정보 다시 확인'}
          </button>
        </div>
        {refreshMessage && <p className="field-help seat-refresh-message" role="status">{refreshMessage}</p>}
        {canShowSeatMap && (
          <div className="seat-preview" id="flight-seat-preview" hidden={!showSeatMap}>
            {showSeatMap && (
              <PublishedSeatMap
                key={publishedLayouts.map(({ id }) => id).join('|')}
                layouts={publishedLayouts}
                aircraftKnown={Boolean(flight.aircraft_type)}
                bookingUrl={bookingUrl}
                selectedLayoutId={selectedLayoutId}
                onUseLayout={canChooseLayout ? (id) => {
                  setSelectedLayoutId(id)
                  setShowSeatMap(false)
                } : undefined}
              />
            )}
          </div>
        )}
      </Panel>
      {layout && <SeatRecommendation key={layout.id + ':' + (flight.aircraft_registration || '')} layout={layout} common={common} />}
    </div>
  )
}
